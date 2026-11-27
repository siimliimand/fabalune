/**
 * The pages' cache module over the query layer (add-story-pages task 2.2,
 * design decision 3). One wrapper per page shape:
 *
 * - story page (tale/book/episode): tagged `story:<id>` + `lang:<lang>`
 * - home and catalog: tagged `catalog:<lang>` + `lang:<lang>`
 * - collection hub: catalog+lang tags plus each member's `story:<id>`
 *
 * Tags let `POST /api/admin/revalidate` purge exactly what a publish touched
 * (`revalidateTag(tag, "max")`; platform-foundation decision 5).
 *
 * `unstable_cache` fixes an entry's tags when the cached function is created,
 * not per call, and a story's id is only known after its (lang, slug) lookup —
 * so wrappers that need the id resolve it UNCACHED first, then create the
 * cached function with the id in scope. The uncached lookup costs one indexed
 * read per render, and renders happen only on ISR cache misses. The cached
 * functions re-resolve everything from the database (a revalidation must
 * serve fresh rows, not the stale ones the first render happened to hold)
 * and re-derive the database inside the cached context via `getDbAsync`
 * (see src/db/client.ts).
 *
 * Visibility: the story-page wrapper serves published AND beta versions
 * (`includeBeta` — beta pages are visitable with the beta label and noindex
 * per the localization spec); the listing wrappers keep published-only, as
 * the catalog/home/collection specs require. Drafts stay unreachable
 * everywhere. All reads go through src/db/queries/content.ts — pages never
 * query Drizzle directly.
 */

import { unstable_cache } from "next/cache";
import { getDbAsync } from "@/db/client";
import {
	type CatalogEntry,
	type CatalogEntryWithCollections,
	getCollectionBySlug,
	getCollectionStories,
	getStoryBySlug,
	getStoryEpisodes,
	type ListedCollection,
	listCatalog,
	listCatalogWithCollections,
	listCollections,
} from "@/db/queries/content";
import type {
	AudioAsset,
	Chapter,
	ChapterI18n,
	Collection,
	CollectionI18n,
	Story,
	StoryI18n,
} from "@/db/schema";
import { catalogTags, collectionTags, storyTags } from "./cache-tags";
import { daysSinceEpochUtc, pickTonightsStory, secondsUntilNextUtcMidnight } from "./tonight";

// ---------------------------------------------------------------------------
// Tag assembly — defined in ./cache-tags (pure; pinned by its unit tests)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Story page (tale page, book overview, episode page — one payload)
// ---------------------------------------------------------------------------

/** The page data of one story language version with its ordered episodes. */
export type StoryPage = {
	story: Story;
	i18n: StoryI18n;
	chapters: Array<{
		chapter: Chapter;
		i18n: ChapterI18n;
		/** The newest `ready` audio asset, or null (no player is rendered). */
		audio: AudioAsset | null;
		/** The free/paid boundary, applied in SQL (drives LockedPanel vs Player). */
		isFree: boolean;
	}>;
};

/**
 * Cached page data for (lang, slug). Beta language versions are served (with
 * the beta label + noindex on the page); a draft, restricted or unknown
 * version turns into null and the page 404s.
 */
export async function getStoryPage(lang: string, slug: string): Promise<StoryPage | null> {
	const found = await getStoryBySlug(await getDbAsync(), lang, slug, { includeBeta: true });
	if (!found) {
		return null;
	}
	const id = found.story.id;
	const getCachedStoryPage = unstable_cache(
		async (): Promise<StoryPage | null> => {
			const db = await getDbAsync();
			const fresh = await getStoryBySlug(db, lang, slug, { includeBeta: true });
			if (!fresh) {
				return null;
			}
			const episodes = await getStoryEpisodes(db, fresh.story, lang);
			return {
				story: fresh.story,
				i18n: fresh.i18n,
				chapters: episodes.map(({ chapter, i18n, audio, isFree }) => ({
					chapter,
					i18n,
					audio,
					isFree,
				})),
			};
		},
		["story-page", lang, slug],
		{ tags: storyTags(id, lang) },
	);
	return getCachedStoryPage();
}

// ---------------------------------------------------------------------------
// Catalog page (server-rendered list + the client filter's payload)
// ---------------------------------------------------------------------------

export type CatalogPage = {
	entries: CatalogEntryWithCollections[];
	/** The language's collections (the filter's dropdown). */
	collections: ListedCollection[];
};

export function getCatalogPage(lang: string): Promise<CatalogPage> {
	const getCachedCatalogPage = unstable_cache(
		async (): Promise<CatalogPage> => {
			const db = await getDbAsync();
			const [entries, collections] = await Promise.all([
				listCatalogWithCollections(db, lang),
				listCollections(db, lang),
			]);
			return { entries, collections };
		},
		["catalog-page", lang],
		{ tags: catalogTags(lang) },
	);
	return getCachedCatalogPage();
}

// ---------------------------------------------------------------------------
// Home page (tonight's story + catalog highlights, nightly rollover)
// ---------------------------------------------------------------------------

export type HomePage = {
	tonightsStory: CatalogEntry | null;
	/** The catalog minus tonight's story, until curation exists (Stage 4). */
	highlights: CatalogEntry[];
};

export function getHomePage(lang: string): Promise<HomePage> {
	const getCachedHomePage = unstable_cache(
		async (): Promise<HomePage> => {
			const db = await getDbAsync();
			const entries = await listCatalog(db, lang);
			const tonightsStory = pickTonightsStory(entries, daysSinceEpochUtc(Date.now()));
			const highlights = tonightsStory
				? entries.filter((entry) => entry.story.id !== tonightsStory.story.id)
				: entries;
			return { tonightsStory, highlights };
		},
		["home-page", lang],
		{
			tags: catalogTags(lang),
			// Tonight's story changes with the UTC day: expire the entry at the
			// next midnight so the highlight rolls over within the night without
			// touching the on-demand tags (design decision 3).
			revalidate: secondsUntilNextUtcMidnight(Date.now()),
		},
	);
	return getCachedHomePage();
}

// ---------------------------------------------------------------------------
// Collection hub
// ---------------------------------------------------------------------------

export type CollectionPage = {
	collection: Collection;
	i18n: CollectionI18n;
	stories: CatalogEntry[];
};

/**
 * Cached hub for a collection's per-language slug. The uncached prelude
 * resolves the collection AND its current members (the member story ids are
 * part of the tag set); the cached function re-resolves both.
 */
export async function getCollectionPage(
	lang: string,
	slug: string,
): Promise<CollectionPage | null> {
	const db = await getDbAsync();
	const found = await getCollectionBySlug(db, lang, slug);
	if (!found) {
		return null;
	}
	const members = await getCollectionStories(db, found.collection.id, lang);
	const memberIds = members.map((entry) => entry.story.id);
	const getCachedCollectionPage = unstable_cache(
		async (): Promise<CollectionPage | null> => {
			const freshDb = await getDbAsync();
			const fresh = await getCollectionBySlug(freshDb, lang, slug);
			if (!fresh) {
				return null;
			}
			return {
				collection: fresh.collection,
				i18n: fresh.i18n,
				stories: await getCollectionStories(freshDb, fresh.collection.id, lang),
			};
		},
		["collection-page", lang, slug],
		{ tags: collectionTags(lang, memberIds) },
	);
	return getCachedCollectionPage();
}
