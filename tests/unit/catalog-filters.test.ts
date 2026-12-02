import { describe, expect, it } from "vitest";
import {
	type CatalogFilterState,
	type FilterableStory,
	filterStories,
	isFilterEmpty,
	LENGTH_BUCKET_THRESHOLDS,
	matchesAgeWindow,
	matchesLengthBucket,
} from "../../src/lib/catalog-filters";

function story(overrides: Partial<FilterableStory> = {}): FilterableStory {
	return {
		slug: "story",
		title: "Story",
		summary: "A story summary.",
		type: "tale",
		ageMin: 4,
		ageMax: 8,
		totalMinutes: 7,
		collections: [],
		coverSrc: null,
		coverAlt: "Story",
		...overrides,
	};
}

describe("matchesAgeWindow (task 3.2, spec 'Age overlap')", () => {
	it("matches a story whose bracket overlaps the requested window", () => {
		// The spec scenario: a story for 4-8 appears under a 6-9 filter.
		expect(matchesAgeWindow(story(), { ageMin: 6, ageMax: 9 })).toBe(true);
	});

	it("rejects a story entirely below or above the window", () => {
		expect(matchesAgeWindow(story({ ageMin: 3, ageMax: 5 }), { ageMin: 6, ageMax: 9 })).toBe(false);
		expect(matchesAgeWindow(story({ ageMin: 10, ageMax: 12 }), { ageMin: 6, ageMax: 9 })).toBe(
			false,
		);
	});

	it("treats touching brackets as overlap (5-7 vs 7-9 share age 7)", () => {
		expect(matchesAgeWindow(story({ ageMin: 5, ageMax: 7 }), { ageMin: 7, ageMax: 9 })).toBe(true);
	});

	it("keeps open-ended windows open", () => {
		expect(matchesAgeWindow(story({ ageMin: 10, ageMax: 12 }), { ageMin: 6 })).toBe(true);
		expect(matchesAgeWindow(story({ ageMin: 3, ageMax: 5 }), { ageMax: 6 })).toBe(true);
		expect(matchesAgeWindow(story({ ageMin: 3, ageMax: 5 }), { ageMin: 6 })).toBe(false);
	});

	it("passes stories through when no age window is set", () => {
		expect(matchesAgeWindow(story(), {})).toBe(true);
	});
});

describe("matchesLengthBucket (task 3.2, spec 'Length filter')", () => {
	const { shortMaxMinutes, mediumMaxMinutes } = LENGTH_BUCKET_THRESHOLDS;

	it("buckets on the query layer's thresholds", () => {
		expect(matchesLengthBucket(shortMaxMinutes - 1, "short")).toBe(true);
		expect(matchesLengthBucket(shortMaxMinutes, "short")).toBe(false);
		expect(matchesLengthBucket(shortMaxMinutes, "medium")).toBe(true); // inclusive boundary
		expect(matchesLengthBucket(mediumMaxMinutes, "medium")).toBe(true); // inclusive boundary
		expect(matchesLengthBucket(mediumMaxMinutes, "long")).toBe(false);
		expect(matchesLengthBucket(mediumMaxMinutes + 1, "long")).toBe(true);
	});

	it("excludes stories without an estimate from a length-filtered listing", () => {
		expect(matchesLengthBucket(null, "short")).toBe(false);
		expect(matchesLengthBucket(null, "medium")).toBe(false);
		expect(matchesLengthBucket(null, "long")).toBe(false);
	});
});

describe("filterStories (task 3.2, spec 'Type and collection combined')", () => {
	const catalog: FilterableStory[] = [
		story({
			slug: "grimm-tale",
			type: "tale",
			ageMin: 4,
			ageMax: 8,
			totalMinutes: 4,
			collections: [{ slug: "grimm", name: "Brothers Grimm" }],
		}),
		story({
			slug: "oz-book",
			type: "book",
			ageMin: 8,
			ageMax: 12,
			totalMinutes: 21,
			collections: [{ slug: "oz", name: "Oz Series" }],
		}),
		story({
			slug: "lone-tale",
			type: "tale",
			ageMin: 6,
			ageMax: 9,
			totalMinutes: null,
			collections: [],
		}),
	];

	it("combines type and collection conjunctively", () => {
		const state: CatalogFilterState = { type: "tale", collectionSlug: "grimm" };
		expect(filterStories(catalog, state).map((entry) => entry.slug)).toEqual(["grimm-tale"]);
	});

	it("applies age overlap and length together", () => {
		const state: CatalogFilterState = { ageMin: 6, ageMax: 9, lengthBucket: "short" };
		// grimm-tale: 4-8 overlaps 6-9, 4 min is short → in. lone-tale: overlaps
		// but no estimate → out of a length-filtered listing. oz-book: 8-12
		// overlaps, but 21 min is long → out.
		expect(filterStories(catalog, state).map((entry) => entry.slug)).toEqual(["grimm-tale"]);
	});

	it("passes everything through with no filters", () => {
		expect(filterStories(catalog, {})).toHaveLength(3);
	});
});

describe("isFilterEmpty", () => {
	it("is true only for the untouched state", () => {
		expect(isFilterEmpty({})).toBe(true);
		expect(isFilterEmpty({ type: "tale" })).toBe(false);
		expect(isFilterEmpty({ collectionSlug: "grimm" })).toBe(false);
		expect(isFilterEmpty({ ageMin: 6 })).toBe(false);
		expect(isFilterEmpty({ ageMax: 9 })).toBe(false);
		expect(isFilterEmpty({ lengthBucket: "long" })).toBe(false);
	});
});
