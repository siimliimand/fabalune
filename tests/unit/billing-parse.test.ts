import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { parseEvent } from "../../src/lib/billing/paddle";

// Sample payloads modeled on Paddle Billing's documented webhook examples
// (developer.paddle.com/webhooks/subscriptions/...): the envelope is
// { event_id, event_type, occurred_at, notification_id, data }, where `data`
// is a snapshot of the whole entity. Extra fields are present on purpose —
// real payloads carry far more than we consume, and Paddle adds fields
// additively.
const subscriptionCreated = {
	event_id: "evt_01hv8x2adt2hy58b2w89p4py4d",
	event_type: "subscription.created",
	occurred_at: "2024-04-12T10:18:49.658605Z",
	notification_id: "ntf_01hv8x2ag2hadnwngnf1qvegrp",
	data: {
		id: "sub_01hv8x29kz0t586xy6zn1a62ny",
		status: "active",
		customer_id: "ctm_01hv6y1jedq4p1n0yqn5ba3ky4",
		address_id: "add_01hv8gq3318ktkfengj2r75gfx",
		business_id: null,
		currency_code: "EUR",
		collection_mode: "automatic",
		billing_cycle: { interval: "month", frequency: 1 },
		items: [
			{
				quantity: 1,
				price: {
					id: "pri_01gsz8x8sawmvhz1pv30nge1ke",
					name: "Fabaluna Monthly",
					type: "standard",
					status: "active",
					product_id: "pro_01gsz4t5hdjse780zja8vvr7jg",
					unit_price: { amount: "499", currency_code: "EUR" },
				},
			},
		],
		custom_data: { userId: "usr_01hv8x2adt2hy58b2w89p4py4d" },
		started_at: "2024-04-12T10:18:47.635628Z",
		first_billed_at: "2024-04-12T10:18:47.635628Z",
		next_billed_at: "2024-05-12T10:18:47.635628Z",
		canceled_at: null,
		current_billing_period: {
			starts_at: "2024-04-12T10:18:47.635628Z",
			ends_at: "2024-05-12T10:18:47.635628Z",
		},
		scheduled_change: null,
		import_meta: null,
		created_at: "2024-04-12T10:18:48.831Z",
		updated_at: "2024-04-12T10:18:49.658605Z",
	},
};

// Cancel at period end: subscription.updated carries scheduled_change
// (action "cancel"), which is when `cancelAt` becomes known.
const subscriptionUpdatedWithScheduledCancel = {
	...subscriptionCreated,
	event_id: "evt_01hv90v8x4yd8s4wqdv4swz4v2",
	event_type: "subscription.updated",
	occurred_at: "2024-04-20T08:00:11.249611Z",
	data: {
		...subscriptionCreated.data,
		scheduled_change: {
			action: "cancel",
			effective_at: "2024-05-12T10:18:47.635628Z",
			resume_at: null,
		},
		updated_at: "2024-04-20T08:00:11.249611Z",
	},
};

// Canceled now: the scheduled change has been consumed, and (per Paddle's
// schema) `current_billing_period` is null for canceled subscriptions.
const subscriptionCanceled = {
	...subscriptionCreated,
	event_id: "evt_01hv90vbenb5d4spnjbbcfh3nk",
	event_type: "subscription.canceled",
	occurred_at: "2024-05-12T10:18:48.108166Z",
	data: {
		...subscriptionCreated.data,
		status: "canceled",
		canceled_at: "2024-05-12T10:18:47.635628Z",
		next_billed_at: null,
		current_billing_period: null,
		scheduled_change: null,
		updated_at: "2024-05-12T10:18:48.108166Z",
	},
};

const customerUpdated = {
	event_id: "evt_01hwbdd7vczv8cj9gy3p5zpwmm",
	event_type: "customer.updated",
	occurred_at: "2024-04-19T09:39:30.145229Z",
	notification_id: "ntf_01hwbdd7w8v4j5d7vqcgzsk2bq",
	data: {
		id: "ctm_01hwbdd78vswth9at3pccnd91v",
		name: "Sofia Reyes",
		email: "sofia@example.com",
		status: "active",
		custom_data: null,
		import_meta: null,
		created_at: "2024-04-12T10:18:45.994Z",
		updated_at: "2024-04-19T09:39:30.090Z",
	},
};

describe("parseEvent — subscription events", () => {
	it("maps subscription.created with a linked user", () => {
		const event = parseEvent(JSON.stringify(subscriptionCreated));
		expect(event).toEqual({
			eventId: "evt_01hv8x2adt2hy58b2w89p4py4d",
			type: "subscription.created",
			occurredAt: Date.parse("2024-04-12T10:18:49.658605Z"),
			subscription: {
				providerSubId: "sub_01hv8x29kz0t586xy6zn1a62ny",
				userId: "usr_01hv8x2adt2hy58b2w89p4py4d",
				status: "active",
				plan: "pri_01gsz8x8sawmvhz1pv30nge1ke",
				currentPeriodEnd: Date.parse("2024-05-12T10:18:47.635628Z"),
				cancelAt: null,
			},
		});
	});

	it("maps a pending cancellation (subscription.updated with scheduled_change)", () => {
		const event = parseEvent(JSON.stringify(subscriptionUpdatedWithScheduledCancel));
		expect(event.subscription).toEqual({
			providerSubId: "sub_01hv8x29kz0t586xy6zn1a62ny",
			userId: "usr_01hv8x2adt2hy58b2w89p4py4d",
			status: "active",
			plan: "pri_01gsz8x8sawmvhz1pv30nge1ke",
			currentPeriodEnd: Date.parse("2024-05-12T10:18:47.635628Z"),
			cancelAt: Date.parse("2024-05-12T10:18:47.635628Z"),
		});
	});

	it("maps subscription.canceled (no billing period, no scheduled change left)", () => {
		const event = parseEvent(JSON.stringify(subscriptionCanceled));
		expect(event.type).toBe("subscription.canceled");
		expect(event.occurredAt).toBe(Date.parse("2024-05-12T10:18:48.108166Z"));
		expect(event.subscription).toEqual({
			providerSubId: "sub_01hv8x29kz0t586xy6zn1a62ny",
			userId: "usr_01hv8x2adt2hy58b2w89p4py4d",
			status: "canceled",
			plan: "pri_01gsz8x8sawmvhz1pv30nge1ke",
			currentPeriodEnd: null,
			cancelAt: null,
		});
	});

	it("ignores a non-cancel scheduled change for cancelAt", () => {
		const event = parseEvent(
			JSON.stringify({
				...subscriptionCreated,
				data: {
					...subscriptionCreated.data,
					scheduled_change: {
						action: "pause",
						effective_at: "2024-06-01T00:00:00Z",
						resume_at: null,
					},
				},
			}),
		);
		expect(event.subscription?.cancelAt).toBeNull();
	});

	it("maps a missing custom_data to a null userId (unlinked subscription)", () => {
		const event = parseEvent(
			JSON.stringify({
				...subscriptionCreated,
				data: { ...subscriptionCreated.data, custom_data: null },
			}),
		);
		expect(event.subscription?.userId).toBeNull();
	});

	it("tolerates unknown keys in custom_data and keeps the userId", () => {
		const event = parseEvent(
			JSON.stringify({
				...subscriptionCreated,
				data: {
					...subscriptionCreated.data,
					custom_data: { userId: "usr_01hv8x2adt2hy58b2w89p4py4d", campaign: "spring" },
				},
			}),
		);
		expect(event.subscription?.userId).toBe("usr_01hv8x2adt2hy58b2w89p4py4d");
	});

	it("still rejects custom_data without a userId", () => {
		expect(() =>
			parseEvent(
				JSON.stringify({
					...subscriptionCreated,
					data: { ...subscriptionCreated.data, custom_data: { campaign: "spring" } },
				}),
			),
		).toThrow(ZodError);
	});

	it("tolerates unknown extra fields from Paddle (payloads evolve additively)", () => {
		const event = parseEvent(
			JSON.stringify({
				...subscriptionCreated,
				some_future_envelope_field: { nested: true },
				data: { ...subscriptionCreated.data, some_future_data_field: "x" },
			}),
		);
		expect(event.eventId).toBe("evt_01hv8x2adt2hy58b2w89p4py4d");
		expect(event.subscription?.status).toBe("active");
	});
});

describe("parseEvent — events without a subscription", () => {
	it("maps customer.updated without a subscription field", () => {
		const event = parseEvent(JSON.stringify(customerUpdated));
		expect(event).toEqual({
			eventId: "evt_01hwbdd7vczv8cj9gy3p5zpwmm",
			type: "customer.updated",
			occurredAt: Date.parse("2024-04-19T09:39:30.145229Z"),
		});
		expect(event.subscription).toBeUndefined();
	});

	it("maps a known subscription event type it can fully read (trialing)", () => {
		const event = parseEvent(
			JSON.stringify({
				...subscriptionCreated,
				event_type: "subscription.trialing",
				data: { ...subscriptionCreated.data, status: "trialing" },
			}),
		);
		expect(event.subscription?.status).toBe("trialing");
	});
});

describe("parseEvent — malformed input throws ZodError", () => {
	it("rejects a body that is not valid JSON", () => {
		expect(() => parseEvent("not json {")).toThrow(ZodError);
		expect(() => parseEvent("")).toThrow(ZodError);
	});

	it("rejects a body that is not an object", () => {
		expect(() => parseEvent("[]")).toThrow(ZodError);
		expect(() => parseEvent("null")).toThrow(ZodError);
		expect(() => parseEvent('"evt_01hv8x2adt2hy58b2w89p4py4d"')).toThrow(ZodError);
	});

	it("rejects a missing event_id", () => {
		const { event_id: _removed, ...withoutEventId } = subscriptionCreated;
		expect(() => parseEvent(JSON.stringify(withoutEventId))).toThrow(ZodError);
	});

	it("rejects a missing or malformed occurred_at", () => {
		const { occurred_at: _dropped, ...withoutOccurredAt } = subscriptionCreated;
		expect(() => parseEvent(JSON.stringify(withoutOccurredAt))).toThrow(ZodError);
		expect(() =>
			parseEvent(JSON.stringify({ ...subscriptionCreated, occurred_at: "2024-04-12 (noon)" })),
		).toThrow(ZodError);
		expect(() =>
			parseEvent(JSON.stringify({ ...subscriptionCreated, occurred_at: "2024-02-30T00:00:00Z" })),
		).toThrow(ZodError);
	});

	it("rejects an unknown subscription status instead of guessing", () => {
		// "expired" is a Paddle *Classic* status that must never reach our rows.
		expect(() =>
			parseEvent(
				JSON.stringify({
					...subscriptionCreated,
					data: { ...subscriptionCreated.data, status: "expired" },
				}),
			),
		).toThrow(ZodError);
	});

	it("rejects a subscription event without a usable data entity", () => {
		expect(() =>
			parseEvent(JSON.stringify({ ...subscriptionCreated, data: { status: "active" } })),
		).toThrow(ZodError);
		expect(() => parseEvent(JSON.stringify({ ...subscriptionCreated, data: [] }))).toThrow(
			ZodError,
		);
	});

	it("rejects a subscription entity without items", () => {
		expect(() =>
			parseEvent(
				JSON.stringify({
					...subscriptionCreated,
					data: { ...subscriptionCreated.data, items: [] },
				}),
			),
		).toThrow(ZodError);
	});
});
