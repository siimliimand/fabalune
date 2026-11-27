/**
 * Provider-neutral processing of billing webhook events (design decision 10,
 * task 8.4). The provider id is not carried by BillingEvent (the event shape is
 * provider-neutral), so it is passed in `opts` — the webhook route derives it
 * from the URL segment, which is the authoritative dispatch key.
 *
 * Guarantees (billing spec, "Idempotent processing" and "Out-of-order events"):
 *  1. An event is recorded at most once: the (provider, event_id) primary key
 *     of webhook_events de-duplicates redeliveries. Mechanism: INSERT with
 *     ON CONFLICT DO NOTHING on that key plus RETURNING — an empty result
 *     means the row already existed, so "duplicate" is returned and nothing
 *     else runs.
 *  2. A subscription event applies only if its occurredAt is strictly newer
 *     than the target row's last_event_at. The guard is enforced by the write
 *     itself (ON CONFLICT DO UPDATE ... WHERE last_event_at < occurredAt), not
 *     by a read-before-write, so a concurrent redelivery cannot apply an older
 *     state between the check and the update. A fresh row has no guard to
 *     fail, so the first event for a provider_sub_id always applies.
 *  3. An event without a subscription is recorded ("accepted") but touches no
 *     subscription row — stored unlinked, entitles nobody.
 *
 * One-batch deviation: design decision 10 says "in one D1 batch", but the
 * de-duplication decision gates the subscription upsert (a duplicate must
 * change nothing, so the upsert must not run at all), and the duplicate /
 * skipped / accepted distinction needs each statement's result. The upsert is
 * therefore a second statement executed only after the insert is confirmed
 * new. Each statement is individually conflict-guarded, which is the property
 * the batch wording was after; the Workers-runtime tests are the arbiter.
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

	// Step 1 — record the event. Empty RETURNING ⇒ the (provider, event_id) row
	// already existed: acknowledge as "duplicate", change nothing further.
	const [recorded] = await db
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
	if (!recorded) {
		return "duplicate";
	}

	const sub = event.subscription;
	if (!sub) {
		// Stored unlinked and entitles nobody (decision 10).
		return "accepted";
	}

	// Steps 2 and 3 — upsert the subscription by the provider_sub_id unique
	// index. setWhere refuses an update whose event is not strictly newer than
	// the stored last_event_at; when it rejects, no row is written and
	// RETURNING yields nothing ("skipped": the event record stays, the
	// subscription keeps its newer state).
	const values = {
		id: newUlid(now),
		userId: sub.userId,
		provider: opts.provider,
		providerSubId: sub.providerSubId,
		plan: sub.plan,
		status: sub.status,
		currentPeriodEnd: sub.currentPeriodEnd,
		cancelAt: sub.cancelAt,
		lastEventAt: event.occurredAt,
		updatedAt: now,
	};
	const [upserted] = await db
		.insert(subscriptions)
		.values(values)
		.onConflictDoUpdate({
			target: subscriptions.providerSubId,
			set: {
				userId: values.userId,
				plan: values.plan,
				status: values.status,
				currentPeriodEnd: values.currentPeriodEnd,
				cancelAt: values.cancelAt,
				lastEventAt: values.lastEventAt,
				updatedAt: values.updatedAt,
			},
			setWhere: sql`${subscriptions.lastEventAt} < ${event.occurredAt}`,
		})
		.returning({ id: subscriptions.id });

	return upserted ? "accepted" : "skipped";
}
