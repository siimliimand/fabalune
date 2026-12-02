import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
	CatalogBrowser,
	type CatalogBrowserStrings,
} from "../../src/components/story/catalog-browser";
import {
	CATALOG_FILTER_MIN,
	catalogLeadKey,
	type FilterableStory,
	presentStoryTypes,
	showCatalogFilters,
} from "../../src/lib/catalog-filters";

/**
 * content-catalog "Catalog browsing" (fix-design-review-findings 6.2–6.5):
 * filters appear only once the catalog is big enough, the type filter and the
 * lead line name only types that exist, the empty state offers one action,
 * and every entry shows its details in one order (length first).
 */

const strings: CatalogBrowserStrings = {
	legend: "Filter stories",
	clear: "Clear filters",
	filterToggle: "Filter",
	filterToggleActive: "Filter ({count})",
	typeLabel: "Type",
	typeAll: "All types",
	typeTale: "Tales",
	typeBook: "Books",
	collectionLabel: "Collection",
	collectionAll: "All collections",
	ageLabel: "Age",
	ageAny: "Any",
	ageFrom: "From",
	ageTo: "to",
	lengthLabel: "Listening length",
	lengthAll: "Any length",
	lengthShort: "Under {max} min",
	lengthMedium: "{min}–{max} min",
	lengthLong: "Over {min} min",
	resultNone: "No stories yet",
	resultOne: "1 story",
	resultMany: "{count} stories",
	empty: "No stories match these filters.",
	emptyClear: "Clear filters",
	storyTypeTale: "Tale",
	storyTypeBook: "Book",
	storyAges: "Ages {min}–{max}",
	storyMinutes: "~{minutes} min",
};

function stories(count: number, type: "tale" | "book" = "tale"): FilterableStory[] {
	return Array.from({ length: count }, (_, i) => ({
		slug: `story-${i}`,
		title: `Story ${i}`,
		summary: "A summary.",
		type,
		ageMin: 4,
		ageMax: 8,
		totalMinutes: 6,
		collections: [],
		coverSrc: null,
		coverAlt: "",
	}));
}

function render(list: FilterableStory[]): string {
	return renderToStaticMarkup(
		createElement(CatalogBrowser, {
			stories: list,
			collections: [],
			strings,
			storyBasePath: "/en/stories",
		}),
	);
}

describe("filters only appear in a big enough catalog", () => {
	it("the threshold is 20", () => {
		expect(CATALOG_FILTER_MIN).toBe(20);
		expect(showCatalogFilters(19)).toBe(false);
		expect(showCatalogFilters(20)).toBe(true);
	});

	it("a small catalog lists everything with no filter controls", () => {
		const html = render(stories(8));
		expect(html).not.toContain("<select");
		expect(html).not.toContain('id="catalog-filters"');
		expect(html).not.toContain(">Filter<");
		expect((html.match(/<li /g) ?? []).length).toBe(8);
	});

	it("a catalog of 20 shows the filters", () => {
		const html = render([...stories(10), ...stories(10, "book")]);
		expect(html).toContain('id="catalog-filters"');
		expect((html.match(/<select/g) ?? []).length).toBe(5);
	});
});

describe("only existing types are offered", () => {
	it("presentStoryTypes lists the types that have a story", () => {
		expect(presentStoryTypes(stories(3))).toEqual(["tale"]);
		expect(presentStoryTypes([...stories(1), ...stories(1, "book")])).toEqual(["tale", "book"]);
		expect(presentStoryTypes([])).toEqual([]);
	});

	it("the lead names only existing types", () => {
		expect(catalogLeadKey(["tale"])).toBe("leadTales");
		expect(catalogLeadKey(["book"])).toBe("leadBooks");
		expect(catalogLeadKey(["tale", "book"])).toBe("lead");
		expect(catalogLeadKey([])).toBe("lead");
	});

	it("a tales-only catalog has no type filter and never mentions books", () => {
		const html = render(stories(25));
		expect(html).toContain('id="catalog-filters"');
		expect(html).not.toContain("All types");
		expect(html).not.toContain("Books");
		expect((html.match(/<select/g) ?? []).length).toBe(4);
	});

	it("a mixed catalog offers both types", () => {
		const html = render([...stories(15), ...stories(10, "book")]);
		expect(html).toContain("All types");
		expect(html).toContain(">Tales<");
		expect(html).toContain(">Books<");
	});
});

describe("entries show length first", () => {
	it("details read length · type · ages", () => {
		expect(render(stories(2))).toContain("~6 min · Tale · Ages 4–8");
	});
});

describe("message keys", () => {
	it("both languages carry the typed leads and the empty-state action", async () => {
		for (const lang of ["en", "de"]) {
			const messages = (await import(`../../src/messages/${lang}.json`)).default;
			for (const key of ["lead", "leadTales", "leadBooks", "emptyClear"]) {
				expect(messages.catalog[key], `${lang}.catalog.${key}`).toBeTruthy();
			}
			expect(messages.home.tagline, `${lang}.home.tagline`).toBeTruthy();
		}
	});

	it("the German age string is grammatical", async () => {
		const de = (await import("../../src/messages/de.json")).default;
		expect(de.story.ages).toBe("{min}–{max} Jahre");
		expect(de.story.ages).not.toMatch(/^Ab /);
	});
});
