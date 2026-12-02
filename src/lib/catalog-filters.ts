/**
 * The catalog filter definitions shared by the client-side filter component
 * and its unit tests (add-story-pages task 3.2, design decision 4).
 *
 * The catalog page server-renders the full published list of the language
 * (seo-discovery forbids content that depends on scripts); this module then
 * filters that payload IN THE CLIENT without a network call. The semantics
 * deliberately mirror the query layer's SQL filters
 * (src/db/queries/content.ts): age matches by overlap of the story's
 * recommended bracket with the requested window, length buckets use the
 * shared thresholds (src/lib/length-buckets.ts — a pure module, so this
 * client-bundled file never imports the query layer), and stories without an estimate never match a
 * length bucket. The unit tests pin this client-side behaviour against the
 * same constants, so the two sides cannot drift.
 */

import { LENGTH_BUCKET_THRESHOLDS, type LengthBucket } from "./length-buckets";

export { LENGTH_BUCKET_THRESHOLDS, type LengthBucket };

export type StoryTypeFilter = "tale" | "book";

/**
 * The filter state: every field optional and conjunctive (same shape as the
 * query layer's CatalogFilters, minus the server-only escape hatches).
 */
export type CatalogFilterState = {
	type?: StoryTypeFilter;
	/** The collection's per-language slug. */
	collectionSlug?: string;
	/** Requested age window; a story matches when its bracket overlaps. */
	ageMin?: number;
	ageMax?: number;
	lengthBucket?: LengthBucket;
};

/** The catalog row the client filter sees (a serializable subset). */
export type FilterableStory = {
	slug: string;
	title: string;
	summary: string;
	type: string;
	ageMin: number;
	ageMax: number;
	totalMinutes: number | null;
	collections: Array<{ slug: string; name: string }>;
	/** The 512 cover URL (null → placeholder tile) and its alt text (add-story-covers decision 11). */
	coverSrc: string | null;
	coverAlt: string;
};

/**
 * Age-overlap matching (content-catalog "Catalog browsing"/"Age overlap"):
 * a story for 4–8 shows under a 6–9 filter. When only one bound of the
 * window is set, the other side is open.
 */
export function matchesAgeWindow(
	story: Pick<FilterableStory, "ageMin" | "ageMax">,
	window: Pick<CatalogFilterState, "ageMin" | "ageMax">,
): boolean {
	if (window.ageMin !== undefined && story.ageMax < window.ageMin) {
		return false;
	}
	if (window.ageMax !== undefined && story.ageMin > window.ageMax) {
		return false;
	}
	return true;
}

/**
 * Length-bucket matching against summed est_minutes (SQL: short < 6,
 * 6 ≤ medium ≤ 10, long > 10). A story without an estimate is excluded from
 * a length-filtered listing — null matches nothing.
 */
export function matchesLengthBucket(totalMinutes: number | null, bucket: LengthBucket): boolean {
	if (totalMinutes === null) {
		return false;
	}
	const { shortMaxMinutes, mediumMaxMinutes } = LENGTH_BUCKET_THRESHOLDS;
	switch (bucket) {
		case "short":
			return totalMinutes < shortMaxMinutes;
		case "medium":
			return totalMinutes >= shortMaxMinutes && totalMinutes <= mediumMaxMinutes;
		case "long":
			return totalMinutes > mediumMaxMinutes;
	}
}

/** The conjunctive filter over a catalog payload. */
export function filterStories(
	stories: readonly FilterableStory[],
	state: CatalogFilterState,
): FilterableStory[] {
	return stories.filter((story) => {
		if (state.type && story.type !== state.type) {
			return false;
		}
		if (
			state.collectionSlug &&
			!story.collections.some((collection) => collection.slug === state.collectionSlug)
		) {
			return false;
		}
		if (!matchesAgeWindow(story, state)) {
			return false;
		}
		if (state.lengthBucket && !matchesLengthBucket(story.totalMinutes, state.lengthBucket)) {
			return false;
		}
		return true;
	});
}

/** True when no filter is set (the "clear filters" affordance can hide). */
export function isFilterEmpty(state: CatalogFilterState): boolean {
	return (
		state.type === undefined &&
		state.collectionSlug === undefined &&
		state.ageMin === undefined &&
		state.ageMax === undefined &&
		state.lengthBucket === undefined
	);
}

/**
 * Below this many published stories a language's catalog shows its whole list
 * and no filter controls (content-catalog "Catalog browsing", "Small
 * catalog"): five filters over eight near-identical tales only add decisions.
 */
export const CATALOG_FILTER_MIN = 20;

export function showCatalogFilters(storyCount: number): boolean {
	return storyCount >= CATALOG_FILTER_MIN;
}

/** The story types that have at least one entry, in display order (tale, book). */
export function presentStoryTypes(stories: ReadonlyArray<{ type: string }>): StoryTypeFilter[] {
	return (["tale", "book"] as const).filter((type) => stories.some((story) => story.type === type));
}

/**
 * Which catalog lead line fits: it names only the types that exist
 * ("Every tale and book…" only when both do — content-catalog "Only existing
 * types offered").
 */
export function catalogLeadKey(
	types: readonly StoryTypeFilter[],
): "lead" | "leadTales" | "leadBooks" {
	if (types.length === 1) {
		return types[0] === "tale" ? "leadTales" : "leadBooks";
	}
	return "lead";
}
