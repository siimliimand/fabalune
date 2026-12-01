/**
 * Provider-neutral processing of billing webhook events (design decision 10,
 * task 8.4). The provider id is not carried by BillingEvent (the event shape is
 * provider-neutral), so it is passed in `opts` — the webhook route derives it
 * from the URL segment, which is the authoritative dispatch key.
 *
 * Guarantees (billing spec, "Idempotent processing" and "Out-of-order events"):
 *  1. An event is recorded at most once: the (provider, event_id) primary key
 *     of webhook_events de-duplicates redeliveries (INSERT ... ON CONFLICT DO
 *     NOTHING ... RETURNING — an empty result means "duplicate").
 *  2. A subscription event applies only if its occurredAt is strictly newer
 *     than the target row's last_event_at. The guard is enforced by the write
 *     itself (ON CONFLICT DO UPDATE ... WHERE last_event_at < occurredAt), not
 *     by a read-before-write. A fresh row has no guard to fail, so the first
 *     event for a provider_sub_id always applies.
 *  3. An event without a subscription is recorded ("accepted") but touches no
 *     subscription row — stored unlinked, entitles nobody.
 *  4. Retries are safe: the subscription upsert and the event record run in
 *     ONE D1 batch (design decision 10), and a D1 batch is a transaction — if
 *     either statement fails, neither is kept, so the provider's retry finds
 *     no event record and applies the update instead of being answered
 *     "duplicate" with the update lost (harden-review-findings 1.1).
 *  5. An update whose payload carries no user id (custom_data absent) keeps
 *     the linked user: user_id = COALESCE(excluded.user_id, user_id).
 *
 * Batch order: the upsert runs FIRST, written as INSERT ... SELECT ... WHERE
 * NOT EXISTS (the event record), so a duplicate delivery changes nothing even
 * though both statements share the batch; the event insert runs second and
 * its RETURNING decides "duplicate". Both statements are evaluated against
 * the same transaction, so the NOT EXISTS check and the event insert cannot
 * interleave with a concurrent delivery.
 *
 * Imports are relative rather than "@/..." on purpose: this module is tested
 * in the Workers runtime (tests/workers/billing-process.test.ts), where the
 * vitest-pool-workers resolver does not apply tsconfig paths — a "@/" runtime
 * import fails to resolve there. Next.js itself resolves tsconfig paths fine,
 * so route handlers keep the "@/..." style.
 */

import { sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import { subscriptions, webhookEvents } from "../../db/schema";
import { newUlid } from "../ulid";
import type { BillingEvent } from "./types";

export async function processBillingEvent(
	db: Db,
	event: BillingEvent,
	opts: { provider: string; now?: number },
): Promise<"accepted" | "duplicate" | "skipped"> {
	const now = opts.now ?? Date.now();

	// The event record — second in every batch. Empty RETURNING ⇒ the
	// (provider, event_id) row already existed: "duplicate".
	const recordEvent = db
		.insert(webhookEvents)
		.values({
			provider: opts.provider,
			eventId: event.eventId,
			type: event.type,
			occurredAt: event.occurredAt,
			receivedAt: now,
			payload: JSON.stringify(event),
		})
		.onConflictDoNothing({ target: [webhookEvents.provider, webhookEvents.eventId] })
		.returning({ eventId: webhookEvents.eventId });

	const sub = event.subscription;
	if (!sub) {
		// Stored unlinked and entitles nobody (decision 10).
		const [recorded] = await recordEvent;
		return recorded ? "accepted" : "duplicate";
	}

	// The guarded upsert by the provider_sub_id unique index. The SELECT
	// yields a row only when the event is not yet recorded (a duplicate must
	// change nothing); setWhere refuses an update whose event is not strictly
	// newer than the stored last_event_at — then RETURNING yields nothing
	// ("skipped": the event record stays, the subscription keeps its newer
	// state).
	// Column order of the SELECT must match the table definition (drizzle
	// inserts into every column in declaration order).
	const upsert = db
		.insert(subscriptions)
		.select(
			sql`SELECT ${newUlid(now)}, ${sub.userId}, ${opts.provider}, ${sub.providerSubId}, ${sub.plan}, ${sub.status}, ${sub.currentPeriodEnd}, ${sub.cancelAt}, ${event.occurredAt}, ${now}
				WHERE NOT EXISTS (
					SELECT 1 FROM webhook_events
					WHERE provider = ${opts.provider} AND event_id = ${event.eventId}
				)`,
		)
		.onConflictDoUpdate({
			target: subscriptions.providerSubId,
			set: {
				userId: sql`COALESCE(excluded.user_id, subscriptions.user_id)`,
				plan: sql`excluded.plan`,
				status: sql`excluded.status`,
				currentPeriodEnd: sql`excluded.current_period_end`,
				cancelAt: sql`excluded.cancel_at`,
				lastEventAt: sql`excluded.last_event_at`,
				updatedAt: sql`excluded.updated_at`,
			},
			setWhere: sql`subscriptions.last_event_at < excluded.last_event_at`,
		})
		.returning({ id: subscriptions.id });

	const [upserted, recorded] = await db.batch([upsert, recordEvent]);
	if (recorded.length === 0) {
		return "duplicate";
	}
	return upserted.length > 0 ? "accepted" : "skipped";
}
