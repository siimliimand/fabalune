import { describe, expect, it } from "vitest";
import {
	type ChapterForEntitlement,
	GRACE_PERIOD_MS,
	isEntitled,
	isEntitledByAny,
	isFreeChapter,
	type StoryForEntitlement,
	type SubscriptionForEntitlement,
} from "../../src/lib/entitlement";

// Fixed clock: arbitrary Unix milliseconds, far from any real "now".
const NOW = 1_700_000_000_000;

const story = (overrides: Partial<StoryForEntitlement> = {}): StoryForEntitlement => ({
	type: "book",
	freeChapters: 2,
	...overrides,
});

const chapter = (number: number): ChapterForEntitlement => ({ number });

const subscription = (
	overrides: Partial<SubscriptionForEntitlement> = {},
): SubscriptionForEntitlement => ({
	status: "active",
	currentPeriodEnd: NOW + 86_400_000, // period still running at NOW
	...overrides,
});

describe("isFreeChapter", () => {
	it("makes every chapter of a tale free, whatever its number", () => {
		for (const number of [1, 5, 99]) {
			expect(isFreeChapter({ type: "tale", freeChapters: 0 }, chapter(number))).toBe(true);
		}
	});

	it("ignores freeChapters for a tale (even 0)", () => {
		expect(isFreeChapter({ type: "tale", freeChapters: 0 }, chapter(1))).toBe(true);
	});

	it("makes chapters numbered up to freeChapters free", () => {
		expect(isFreeChapter(story(), chapter(1))).toBe(true);
		expect(isFreeChapter(story(), chapter(2))).toBe(true);
	});

	it("treats the boundary chapter number == freeChapters as free", () => {
		expect(isFreeChapter(story({ freeChapters: 7 }), chapter(7))).toBe(true);
	});

	it("locks chapters numbered past freeChapters", () => {
		expect(isFreeChapter(story(), chapter(3))).toBe(false);
		expect(isFreeChapter(story(), chapter(10))).toBe(false);
	});

	it("honours freeChapters = 0 (no free chapters)", () => {
		expect(isFreeChapter(story({ freeChapters: 0 }), chapter(1))).toBe(false);
	});

	it("makes every chapter free when freeChapters exceeds all chapter numbers", () => {
		for (const number of [1, 2, 3]) {
			expect(isFreeChapter(story({ freeChapters: 100 }), chapter(number))).toBe(true);
		}
	});
});

describe("isEntitled", () => {
	it("denies a missing subscription", () => {
		expect(isEntitled(null, NOW)).toBe(false);
	});

	describe("active and trialing within the period", () => {
		for (const status of ["active", "trialing"] as const) {
			it(`grants ${status} before the period end`, () => {
				expect(isEntitled(subscription({ status }), NOW)).toBe(true);
			});

			it(`grants ${status} exactly at the period end (inclusive bound)`, () => {
				expect(isEntitled(subscription({ status, currentPeriodEnd: NOW }), NOW)).toBe(true);
			});

			it(`grants ${status} past the period end within the default grace window`, () => {
				expect(
					isEntitled(subscription({ status, currentPeriodEnd: NOW - GRACE_PERIOD_MS + 1 }), NOW),
				).toBe(true);
			});

			it(`grants ${status} exactly at period end + grace (inclusive bound)`, () => {
				expect(
					isEntitled(subscription({ status, currentPeriodEnd: NOW - GRACE_PERIOD_MS }), NOW),
				).toBe(true);
			});

			it(`denies ${status} one millisecond past period end + grace`, () => {
				expect(
					isEntitled(subscription({ status, currentPeriodEnd: NOW - GRACE_PERIOD_MS - 1 }), NOW),
				).toBe(false);
			});

			it(`denies ${status} far past the period end and grace`, () => {
				expect(
					isEntitled(subscription({ status, currentPeriodEnd: NOW - 2 * GRACE_PERIOD_MS }), NOW),
				).toBe(false);
			});

			it(`honours a custom graceMs override for ${status}`, () => {
				const sub = subscription({ status, currentPeriodEnd: NOW - 1000 });
				expect(isEntitled(sub, NOW, 1000)).toBe(true); // exactly period end + grace
				expect(isEntitled(sub, NOW, 999)).toBe(false);
				expect(isEntitled(sub, NOW, 0)).toBe(false); // grace disabled
			});
		}
	});

	it("denies active/trialing with a null period end (fail-safe: unbounded periods entitle nobody)", () => {
		expect(isEntitled(subscription({ status: "active", currentPeriodEnd: null }), NOW)).toBe(false);
		expect(isEntitled(subscription({ status: "trialing", currentPeriodEnd: null }), NOW)).toBe(
			false,
		);
	});

	it("grants past_due regardless of the period end", () => {
		expect(isEntitled(subscription({ status: "past_due", currentPeriodEnd: NOW + 1 }), NOW)).toBe(
			true,
		);
		expect(
			isEntitled(subscription({ status: "past_due", currentPeriodEnd: NOW - 999_999 }), NOW),
		).toBe(true);
	});

	it("grants past_due even with a null period end", () => {
		expect(isEntitled(subscription({ status: "past_due", currentPeriodEnd: null }), NOW)).toBe(
			true,
		);
	});

	it("denies paused and canceled whatever the period end says", () => {
		const stillInside = { currentPeriodEnd: NOW + 86_400_000 };
		expect(isEntitled(subscription({ status: "paused", ...stillInside }), NOW)).toBe(false);
		expect(isEntitled(subscription({ status: "canceled", ...stillInside }), NOW)).toBe(false);
	});

	it("denies an unknown status (fail-safe; new provider values must be granted deliberately)", () => {
		expect(isEntitled(subscription({ status: "incomplete" }), NOW)).toBe(false);
	});

	it("uses the documented default grace of 24 h", () => {
		expect(GRACE_PERIOD_MS).toBe(86_400_000);
	});
});

describe("isEntitledByAny", () => {
	it("is false for no subscriptions", () => {
		expect(isEntitledByAny([], NOW)).toBe(false);
	});

	it("is true when any subscription is entitled, regardless of order", () => {
		const canceled = subscription({ status: "canceled" });
		const active = subscription({ status: "active" });
		expect(isEntitledByAny([canceled, active], NOW)).toBe(true);
		expect(isEntitledByAny([active, canceled], NOW)).toBe(true);
	});

	it("is false when none is entitled", () => {
		expect(
			isEntitledByAny(
				[
					subscription({ status: "paused" }),
					subscription({ status: "active", currentPeriodEnd: null }),
				],
				NOW,
			),
		).toBe(false);
	});
});
