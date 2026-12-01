// The `@/` alias is safe here ONLY because the import is type-only: it is
// erased at compile time, so the workers vitest project never has to resolve
// it at runtime (the documented value-import rule lives in src/lib/stream.ts).
// A future VALUE import from `@/` in this file would break tests/workers and
// must stay relative.
import type { Chapter, Story, Subscription } from "@/db/schema";

/**
 * Pure access decisions shared by every gate that serves story content
 * (design decision 11). Kept free of framework and database imports beyond the
 * row types so the functions run unchanged in unit tests and inside the
 * Workers runtime. The picks below deliberately decouple the functions from
 * full rows: a stream handler can pass cheap `Pick`s instead of fetching
 * entire stories or subscriptions.
 */

/** The only story fields `isFreeChapter` needs. */
export type StoryForEntitlement = Pick<Story, "type" | "freeChapters">;

/** The only chapter fields `isFreeChapter` needs. */
export type ChapterForEntitlement = Pick<Chapter, "number">;

/** The only subscription fields `isEntitled` needs. */
export type SubscriptionForEntitlement = Pick<Subscription, "status" | "currentPeriodEnd">;

/**
 * Grace window granted to an `active`/`trialing` subscription beyond its
 * `currentPeriodEnd`: 24 hours (design decision 11 leaves the value to this
 * change). The grace period guards against a missed cancellation event — if
 * the provider's "canceled" webhook was lost, a subscriber is not locked out
 * the instant the period ends. `add-subscription-checkout` must review this
 * value against real provider behaviour (renewal timing, webhook retries).
 */
export const GRACE_PERIOD_MS = 86_400_000;

/**
 * Whether a chapter may be read or streamed without a subscription.
 *
 * A tale is always free; for a book, chapters 1..`freeChapters` are free
 * (`freeChapters` defaults to 1 in the schema; 0 means no free chapter at all
 * and falls out of the comparison naturally).
 */
export function isFreeChapter(story: StoryForEntitlement, chapter: ChapterForEntitlement): boolean {
	if (story.type === "tale") {
		return true;
	}
	return chapter.number <= story.freeChapters;
}

/**
 * Whether a user with this subscription may access paid chapters.
 *
 * Mapping by status (the app-level conventions documented on the schema;
 * unknown statuses are denied — fail-safe, since `status` is plain text and a
 * new provider value must be granted deliberately):
 *
 * | status      | entitled when                                  |
 * | ----------- | ---------------------------------------------- |
 * | "active"    | `now <= currentPeriodEnd + grace`              |
 * | "trialing"  | same as "active"                               |
 * | "past_due"  | always — the provider is still retrying the    |
 * |             | failed renewal (design decision 11, baseline   |
 * |             | `billing`: failed renewals)                    |
 * | "paused"    | never                                          |
 * | "canceled"  | never                                          |
 * | anything    | never (fail-safe)                              |
 *
 * Fail-safe on the period end: `currentPeriodEnd` may be null (decision 10
 * allows events without it). Null is treated as NOT entitled — we only grant
 * what we can bound, in the same spirit as decision 10's "an event whose
 * subscription has no user id entitles nobody". `add-subscription-checkout`
 * must revisit both this rule and `GRACE_PERIOD_MS` against real provider
 * behaviour.
 *
 * `now` and `graceMs` are Unix milliseconds; `graceMs` defaults to
 * `GRACE_PERIOD_MS` (0 disables the grace window). The entitlement window is
 * inclusive of its upper bound: a subscription is entitled while
 * `now <= currentPeriodEnd + graceMs`.
 */
export function isEntitled(
	subscription: SubscriptionForEntitlement | null,
	now: number,
	graceMs?: number,
): boolean {
	if (subscription === null) {
		return false;
	}
	switch (subscription.status) {
		case "past_due":
			// The provider is still retrying the failed renewal, so access
			// continues until the provider settles the status (decision 11).
			return true;
		case "active":
		case "trialing": {
			const periodEnd = subscription.currentPeriodEnd;
			if (periodEnd === null) {
				// Fail-safe: an unbounded period entitles nobody (see above).
				return false;
			}
			return now <= periodEnd + (graceMs ?? GRACE_PERIOD_MS);
		}
		default:
			// "paused", "canceled", and any unknown status.
			return false;
	}
}

/**
 * Whether a user holding these subscriptions may access paid chapters: true
 * when ANY of them is entitled by {@link isEntitled} (which stays the single
 * decision function — billing "Entitlement from subscription state"). Taking
 * every row instead of the most recently heard-from one means a late event on
 * an old, canceled subscription cannot lock out a user whose newer
 * subscription is active (harden-review-findings 1.3).
 */
export function isEntitledByAny(
	subscriptions: readonly SubscriptionForEntitlement[],
	now: number,
	graceMs?: number,
): boolean {
	return subscriptions.some((subscription) => isEntitled(subscription, now, graceMs));
}
