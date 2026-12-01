import { describe, expect, it } from "vitest";
import {
	daysSinceEpochUtc,
	pickTonightsStory,
	secondsUntilNextUtcMidnight,
	type TonightCandidate,
	tonightPlayback,
} from "../../src/lib/tonight";

function entry(title: string, type = "tale", status = "published"): TonightCandidate {
	return { story: { type }, i18n: { status, title } };
}

describe("pickTonightsStory (task 2.3)", () => {
	const catalog = [
		entry("The Three Little Pigs"),
		entry("Cinderella"),
		entry("The Wonderful Wizard of Oz", "book"), // books never star
		entry("Little Red Riding Hood"),
		entry("Beta Retelling", "tale", "beta"), // beta never stars
		entry("Draft Retelling", "tale", "draft"), // draft never stars
	];

	it("picks by day index over the title-ordered published tales", () => {
		// Published tales, title-ordered: Cinderella, Little Red Riding Hood,
		// The Three Little Pigs. Day 0 → first, day 2 → third.
		expect(pickTonightsStory(catalog, 0)?.i18n.title).toBe("Cinderella");
		expect(pickTonightsStory(catalog, 1)?.i18n.title).toBe("Little Red Riding Hood");
		expect(pickTonightsStory(catalog, 2)?.i18n.title).toBe("The Three Little Pigs");
	});

	it("picks the same tale for every call on the same day", () => {
		const day = daysSinceEpochUtc(Date.parse("2026-11-27T23:59:59Z"));
		const first = pickTonightsStory(catalog, day);
		const second = pickTonightsStory(catalog, day);
		expect(second).toBe(first);
		expect(first?.i18n.title).toBe(pickTonightsStory(catalog, day)?.i18n.title);
	});

	it("rotates to the next tale on the next day, wrapping around", () => {
		const count = pickTonightsStory(catalog, 0) ? 3 : 0; // 3 published tales
		expect(count).toBe(3);
		const day = 40; // 40 mod 3 = 1, 41 mod 3 = 2, 42 mod 3 = 0
		expect(pickTonightsStory(catalog, day)?.i18n.title).toBe("Little Red Riding Hood");
		expect(pickTonightsStory(catalog, day + 1)?.i18n.title).toBe("The Three Little Pigs");
		expect(pickTonightsStory(catalog, day + 2)?.i18n.title).toBe("Cinderella");
	});

	it("never picks a book, beta or draft entry", () => {
		for (let day = 0; day < 6; day++) {
			const picked = pickTonightsStory(catalog, day);
			expect(picked?.story.type).toBe("tale");
			expect(picked?.i18n.status).toBe("published");
		}
	});

	it("answers null for an empty catalog", () => {
		expect(pickTonightsStory([], 0)).toBeNull();
		expect(pickTonightsStory([entry("Only A Book", "book")], 5)).toBeNull();
	});

	it("keeps picking the single tale every day", () => {
		const only = [entry("The Only Tale")];
		expect(pickTonightsStory(only, 0)?.i18n.title).toBe("The Only Tale");
		expect(pickTonightsStory(only, 1)?.i18n.title).toBe("The Only Tale");
	});

	it("tolerates negative day arithmetic without escaping the index", () => {
		// -7 mod 3 over the non-negative wrap: index 2 → the third tale.
		expect(pickTonightsStory(catalog, -7)?.i18n.title).toBe("The Three Little Pigs");
	});
});

describe("UTC-day helpers (task 2.2)", () => {
	it("counts whole UTC days since the epoch", () => {
		expect(daysSinceEpochUtc(0)).toBe(0);
		// 2026-11-27T00:00:00Z, computed: 20784 whole days after the epoch.
		expect(daysSinceEpochUtc(Date.parse("2026-11-27T00:00:00Z"))).toBe(20784);
		// Before UTC midnight the count stays on the previous day.
		expect(daysSinceEpochUtc(Date.parse("2026-11-27T23:59:59Z"))).toBe(20784);
	});

	it("measures seconds to the next UTC midnight", () => {
		expect(secondsUntilNextUtcMidnight(Date.parse("2026-11-27T00:00:00Z"))).toBe(86_400);
		expect(secondsUntilNextUtcMidnight(Date.parse("2026-11-27T23:59:30Z"))).toBe(30);
		// Never zero or negative — unstable_cache needs a positive revalidate.
		expect(secondsUntilNextUtcMidnight(Date.parse("2026-11-27T23:59:59.500Z"))).toBe(1);
	});
});

describe("tonightPlayback (refine-bedtime-ritual task 1.3)", () => {
	it("returns the first chapter's ready master", () => {
		expect(
			tonightPlayback([
				{ chapter: { id: "c1" }, i18n: { id: "ci1" }, audio: { id: "a1", durationS: 328 } },
			]),
		).toEqual({ chapterId: "c1", chapterI18nId: "ci1", audio: { id: "a1", durationS: 328 } });
	});

	it("is null without a ready narration or chapters", () => {
		expect(
			tonightPlayback([{ chapter: { id: "c1" }, i18n: { id: "ci1" }, audio: null }]),
		).toBeNull();
		expect(tonightPlayback([])).toBeNull();
	});
});
