/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema";
import { processBillingEvent } from "../../src/lib/billing/process";
// Type-only import: processBillingEvent is provider-neutral, so no Paddle or
// registry module is involved here — events are built inline.
import type { BillingEvent } from "../../src/lib/billing/types";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (same recipe as tests/workers/migrations.test.ts).
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;

const db = drizzle(env.DB, { schema });

// Every row these tests write carries this provider id, so the afterEach
// delete-by-provider clears both billing tables completely (delete by
// provider/event_id for webhook_events and by provider_sub_id owner for
// subscriptions), keeping reruns and neighbouring test files idempotent.
const PROVIDER = "paddle";

// Fixed epoch so occurredAt / receivedAt assertions are deterministic.
const T0 = 1_767_225_600_000; // 2026-01-01T00:00:00Z
const MONTH = 30 * 24 * 60 * 60 * 1000;

type SubscriptionFields = NonNullable<BillingEvent["subscription"]>;

let eventSeq = 0;

/** Build a BillingEvent with defaults, overriding any field. `subscription: null` drops it. */
function subEvent(
	overrides: {
		eventId?: string;
		type?: string;
		occurredAt?: number;
		subscription?: Partial<SubscriptionFields> | null;
	} = {},
): BillingEvent {
	const base: SubscriptionFields = {
		providerSubId: "sub_default",
		userId: "user_default",
		status: "active",
		plan: null,
		currentPeriodEnd: null,
		cancelAt: null,
	};
	return {
		eventId: overrides.eventId ?? `evt_test_${++eventSeq}`,
		type: overrides.type ?? "subscription.updated",
		occurredAt: overrides.occurredAt ?? T0,
		...(overrides.subscription === null
			? {}
			: { subscription: { ...base, ...overrides.subscription } }),
	};
}

describe("processBillingEvent on D1 (Workers runtime)", () => {
	beforeAll(async () => {
		// Idempotent: only unrecorded migrations run (see migrations.test.ts).
		await applyD1Migrations(env.DB, migrations);
	});

	afterEach(async () => {
		await db.delete(schema.webhookEvents).where(eq(schema.webhookEvents.provider, PROVIDER));
		await db.delete(schema.subscriptions).where(eq(schema.subscriptions.provider, PROVIDER));
	});

	it("records a new event and upserts its subscription", async () => {
		const event = subEvent({
			eventId: "evt_new_1",
			occurredAt: T0,
			subscription: {
				providerSubId: "sub_new",
				userId: "user_1",
				status: "active",
				plan: "family-monthly",
				currentPeriodEnd: T0 + MONTH,
				cancelAt: null,
			},
		});

		await expect(
			processBillingEvent(db, event, { provider: PROVIDER, now: T0 + 100 }),
		).resolves.toBe("accepted");

		// Every column of the stored row: app-generated ULID id, provider from
		// opts, lastEventAt = occurredAt, updatedAt = receivedAt.
		const [row] = await db
			.select()
			.from(schema.subscriptions)
			.where(eq(schema.subscriptions.providerSubId, "sub_new"));
		expect(row).toEqual({
			id: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/),
			userId: "user_1",
			provider: PROVIDER,
			providerSubId: "sub_new",
			plan: "family-monthly",
			status: "active",
			currentPeriodEnd: T0 + MONTH,
			cancelAt: null,
			lastEventAt: T0,
			updatedAt: T0 + 100,
		});

		// The event record carries the timestamps and its payload round-trips
		// the event JSON exactly.
		const [record] = await db
			.select()
			.from(schema.webhookEvents)
			.where(
				and(
					eq(schema.webhookEvents.provider, PROVIDER),
					eq(schema.webhookEvents.eventId, "evt_new_1"),
				),
			);
		expect(record?.payload).toBe(JSON.stringify(event));
		expect(JSON.parse(record?.payload ?? "null")).toEqual(event);
		expect(record).toMatchObject({
			provider: PROVIDER,
			eventId: "evt_new_1",
			type: "subscription.updated",
			occurredAt: T0,
			receivedAt: T0 + 100,
		});

		// A newer event for the same provider_sub_id takes the UPDATE arm of
		// the upsert: same row id, new values; an update without a user id
		// (custom_data absent) keeps the linked user.
		const update = subEvent({
			eventId: "evt_new_2",
			occurredAt: T0 + 1000,
			subscription: {
				providerSubId: "sub_new",
				userId: null,
				status: "past_due",
				plan: null,
				currentPeriodEnd: null,
			},
		});
		await expect(
			processBillingEvent(db, update, { provider: PROVIDER, now: T0 + 1100 }),
		).resolves.toBe("accepted");
		const [updated] = await db
			.select()
			.from(schema.subscriptions)
			.where(eq(schema.subscriptions.providerSubId, "sub_new"));
		expect(updated.id).toBe(row.id);
		expect(updated).toEqual({
			id: row.id,
			userId: "user_1",
			provider: PROVIDER,
			providerSubId: "sub_new",
			plan: null,
			status: "past_due",
			currentPeriodEnd: null,
			cancelAt: null,
			lastEventAt: T0 + 1000,
			updatedAt: T0 + 1100,
		});
		await expect(db.$count(schema.subscriptions)).resolves.toBe(1);
	});

	it("answers duplicate for a redelivered event and changes nothing", async () => {
		const first = subEvent({
			eventId: "evt_dup",
			occurredAt: T0,
			subscription: {
				providerSubId: "sub_dup",
				userId: "user_a",
				status: "active",
				plan: "single-monthly",
				currentPeriodEnd: T0 + MONTH,
			},
		});
		await expect(processBillingEvent(db, first, { provider: PROVIDER, now: T0 })).resolves.toBe(
			"accepted",
		);
		const [before] = await db
			.select()
			.from(schema.subscriptions)
			.where(eq(schema.subscriptions.providerSubId, "sub_dup"));

		// Same (provider, event_id), but every other field changed — if the
		// second delivery were processed, these would overwrite the row.
		const replay = subEvent({
			eventId: "evt_dup",
			occurredAt: T0 + 5000,
			subscription: {
				providerSubId: "sub_dup",
				userId: "user_b",
				status: "paused",
				plan: "family-yearly",
				currentPeriodEnd: T0 + 999,
			},
		});
		await expect(
			processBillingEvent(db, replay, { provider: PROVIDER, now: T0 + 5000 }),
		).resolves.toBe("duplicate");

		const [after] = await db
			.select()
			.from(schema.subscriptions)
			.where(eq(schema.subscriptions.providerSubId, "sub_dup"));
		expect(after).toEqual(before);

		// The event log still holds exactly one record for that event id.
		await expect(
			db.$count(
				schema.webhookEvents,
				and(
					eq(schema.webhookEvents.provider, PROVIDER),
					eq(schema.webhookEvents.eventId, "evt_dup"),
				),
			),
		).resolves.toBe(1);
	});

	it("skips an older event after a newer one and keeps the newer state", async () => {
		const newer = subEvent({
			eventId: "evt_newer",
			occurredAt: T0 + 5000,
			subscription: {
				providerSubId: "sub_order",
				userId: "user_c",
				status: "active",
				plan: "family-monthly",
				currentPeriodEnd: T0 + 2 * MONTH,
			},
		});
		await expect(
			processBillingEvent(db, newer, { provider: PROVIDER, now: T0 + 5000 }),
		).resolves.toBe("accepted");

		const older = subEvent({
			eventId: "evt_older",
			occurredAt: T0,
			subscription: {
				providerSubId: "sub_order",
				userId: "user_old",
				status: "trialing",
				plan: "old-plan",
				currentPeriodEnd: T0 + 1000,
			},
		});
		await expect(
			processBillingEvent(db, older, { provider: PROVIDER, now: T0 + 6000 }),
		).resolves.toBe("skipped");

		// The subscription keeps the newer state; only the event log grew.
		const [row] = await db
			.select()
			.from(schema.subscriptions)
			.where(eq(schema.subscriptions.providerSubId, "sub_order"));
		expect(row).toMatchObject({
			userId: "user_c",
			status: "active",
			plan: "family-monthly",
			currentPeriodEnd: T0 + 2 * MONTH,
			lastEventAt: T0 + 5000,
			updatedAt: T0 + 5000,
		});

		// "Not newer than last_event_at" includes equal timestamps.
		const same = subEvent({
			eventId: "evt_same",
			occurredAt: T0 + 5000,
			subscription: { providerSubId: "sub_order", userId: "user_same", status: "paused" },
		});
		await expect(
			processBillingEvent(db, same, { provider: PROVIDER, now: T0 + 7000 }),
		).resolves.toBe("skipped");
		const [unchanged] = await db
			.select()
			.from(schema.subscriptions)
			.where(eq(schema.subscriptions.providerSubId, "sub_order"));
		expect(unchanged.userId).toBe("user_c");

		// Both out-of-order events were recorded (accepted event + 2 skipped).
		await expect(
			db.$count(schema.webhookEvents, eq(schema.webhookEvents.provider, PROVIDER)),
		).resolves.toBe(3);
		const [olderRecord] = await db
			.select()
			.from(schema.webhookEvents)
			.where(
				and(
					eq(schema.webhookEvents.provider, PROVIDER),
					eq(schema.webhookEvents.eventId, "evt_older"),
				),
			);
		expect(olderRecord).toMatchObject({ occurredAt: T0, receivedAt: T0 + 6000 });
	});

	it("stores an event whose subscription has no user id, unlinked", async () => {
		const event = subEvent({
			eventId: "evt_unlinked",
			occurredAt: T0,
			subscription: {
				providerSubId: "sub_nobody",
				userId: null,
				status: "active",
				plan: "single-monthly",
				currentPeriodEnd: T0 + MONTH,
			},
		});
		await expect(processBillingEvent(db, event, { provider: PROVIDER, now: T0 })).resolves.toBe(
			"accepted",
		);

		// The row is stored with user_id NULL: no user account is linked, so
		// nothing is entitled by it (decision 10, "entitles nobody").
		const [row] = await db
			.select()
			.from(schema.subscriptions)
			.where(eq(schema.subscriptions.providerSubId, "sub_nobody"));
		expect(row).toEqual({
			id: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/),
			userId: null,
			provider: PROVIDER,
			providerSubId: "sub_nobody",
			plan: "single-monthly",
			status: "active",
			currentPeriodEnd: T0 + MONTH,
			cancelAt: null,
			lastEventAt: T0,
			updatedAt: T0,
		});
	});

	it("rolls back the event record when the upsert fails, so the retry applies it", async () => {
		// A trigger makes the subscription write fail exactly like a D1 error
		// would; the batch is a transaction, so the event must not be recorded.
		await env.DB.exec(
			"CREATE TRIGGER fail_sub_insert BEFORE INSERT ON subscriptions BEGIN SELECT RAISE(ABORT, 'boom'); END",
		);
		const event = subEvent({
			eventId: "evt_retry",
			occurredAt: T0,
			subscription: { providerSubId: "sub_retry", userId: "user_retry", status: "active" },
		});
		try {
			await expect(
				processBillingEvent(db, event, { provider: PROVIDER, now: T0 }),
			).rejects.toThrow();
		} finally {
			await env.DB.exec("DROP TRIGGER fail_sub_insert");
		}
		await expect(db.$count(schema.webhookEvents)).resolves.toBe(0);
		await expect(db.$count(schema.subscriptions)).resolves.toBe(0);

		// The provider's redelivery of the same event is applied, not "duplicate".
		await expect(
			processBillingEvent(db, event, { provider: PROVIDER, now: T0 + 10 }),
		).resolves.toBe("accepted");
		const [row] = await db
			.select()
			.from(schema.subscriptions)
			.where(eq(schema.subscriptions.providerSubId, "sub_retry"));
		expect(row).toMatchObject({ userId: "user_retry", status: "active", lastEventAt: T0 });
		await expect(
			processBillingEvent(db, event, { provider: PROVIDER, now: T0 + 20 }),
		).resolves.toBe("duplicate");
	});

	it("records an event without a subscription once (accepted, then duplicate)", async () => {
		const event = subEvent({
			eventId: "evt_customer",
			type: "customer.updated",
			subscription: null,
		});
		await expect(processBillingEvent(db, event, { provider: PROVIDER, now: T0 })).resolves.toBe(
			"accepted",
		);
		await expect(processBillingEvent(db, event, { provider: PROVIDER, now: T0 })).resolves.toBe(
			"duplicate",
		);
		await expect(db.$count(schema.subscriptions)).resolves.toBe(0);
	});
});
