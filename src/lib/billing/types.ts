/**
 * Provider-neutral billing contract (design decision 10 of
 * `add-platform-foundation`).
 *
 * The payment provider is still undecided (site plan §1.2, proposal B: Paddle
 * vs Stripe Managed Payments), so everything downstream — the webhook route,
 * `processBillingEvent`, the entitlement functions — codes against these types,
 * never against Paddle's. Adding a Stripe adapter later means implementing the
 * same two functions, nothing else.
 */

/**
 * Subscription status, normalized across providers. Mirrors Paddle Billing's
 * documented status set exactly (developer.paddle.com: subscription statuses
 * are `trialing`, `active`, `past_due`, `paused`, `canceled`), which is why the
 * Paddle adapter can map 1:1 and must reject unknown values instead of
 * guessing.
 */
export type BillingSubscriptionStatus = "active" | "trialing" | "past_due" | "paused" | "canceled";

/**
 * A billing event as parsed from a verified webhook payload.
 */
export type BillingEvent = {
	eventId: string; // provider's event id, used for de-duplication
	type: string;
	occurredAt: number; // ms
	subscription?: {
		providerSubId: string;
		userId: string | null; // from the checkout's custom data
		status: BillingSubscriptionStatus;
		plan: string | null;
		currentPeriodEnd: number | null;
		cancelAt: number | null;
	};
};

/**
 * A webhook source: verify that a raw delivery came from the provider, then
 * parse the raw body into the neutral {@link BillingEvent} shape.
 *
 * `verifyWebhook` takes the raw (never re-serialized) body because providers
 * sign exact bytes; `parseEvent` is only called after verification succeeds.
 */
export interface BillingProvider {
	readonly id: string;
	verifyWebhook(rawBody: string, headers: Headers): Promise<boolean>;
	parseEvent(rawBody: string): BillingEvent;
}
