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

import { and, asc, eq } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { type Db, getDbAsync } from "@/db/client";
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
	listCollectionMemberIds,
	listCollections,
	listCollectionVersionLangs,
	listStoryChapterLangs,
	listStoryVersionLangs,
	type StoryVersionLang,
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
import { collectionI18n, storyCollections } from "@/db/schema";
import { catalogTags, collectionTags, storyTags } from "./cache-tags";
import {
	daysSinceEpochUtc,
	pickTonightsStory,
	secondsUntilNextUtcMidnight,
	type TonightPlayback,
	tonightPlayback,
} from "./tonight";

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
	/**
	 * The story's published language versions — the hreflang cluster of the
	 * page (self included when this version is published; add-seo-base
	 * decision 2). Beta versions of OTHER languages never appear here, and a
	 * beta current version is absent from its own cluster.
	 */
	siblings: StoryVersionLang[];
	/**
	 * Books only (empty for a tale): the chapter numbers that exist per
	 * language, so an episode page advertises a sibling only where that
	 * sibling has the same episode.
	 */
	siblingChapters: Record<string, number[]>;
	/**
	 * The story's collection memberships in this language (id for the
	 * related-stories query, slug/name for the hub links).
	 */
	collections: Array<{ id: string; slug: string; name: string }>;
	/**
	 * Related stories: other published stories sharing a collection in the
	 * language, self-excluded, deduplicated, capped at three (add-seo-base
	 * decision 7). Cached with the page — the documented staleness trade-off.
	 */
	related: Array<{
		slug: string;
		title: string;
		summary: string;
		type: string;
		ageMin: number;
		ageMax: number;
		totalMinutes: number | null;
		/** The listing card's cover (add-story-covers decision 11). */
		coverVersion: number | null;
		coverAlt: string | null;
	}>;
};

/** The related-stories cap (design decision 7). */
const RELATED_STORIES_CAP = 3;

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
			// Siblings, memberships and the related block ride on the same
			// payload under the same `story:<id>` tags (no tag-contract change):
			// publishing a sibling version purges this entry too, and a story
			// joining a collection refreshes these lists at the story's next
			// revalidation (the C05 publish step purges both tags anyway).
			const [siblings, memberships, chapterLangs] = await Promise.all([
				listStoryVersionLangs(db, fresh.story.id),
				dbStoryCollections(db, fresh.story.id, lang),
				fresh.story.type === "book"
					? listStoryChapterLangs(db, fresh.story.id)
					: Promise.resolve([]),
			]);
			const siblingChapters: Record<string, number[]> = {};
			for (const { lang: chapterLang, number } of chapterLangs) {
				const list = siblingChapters[chapterLang];
				if (list) {
					list.push(number);
				} else {
					siblingChapters[chapterLang] = [number];
				}
			}
			const related = await relatedStories(db, lang, fresh.story.id, memberships);
			return {
				story: fresh.story,
				i18n: fresh.i18n,
				chapters: episodes.map(({ chapter, i18n, audio, isFree }) => ({
					chapter,
					i18n,
					audio,
					isFree,
				})),
				siblings,
				siblingChapters,
				collections: memberships,
				related,
			};
		},
		["story-page", lang, slug],
		{ tags: storyTags(id, lang) },
	);
	return getCachedStoryPage();
}

/**
 * A story's collection memberships in a language: per-language slug and
 * display name, plus the collection id the related-stories query needs.
 */
async function dbStoryCollections(
	db: Db,
	storyId: string,
	lang: string,
): Promise<Array<{ id: string; slug: string; name: string }>> {
	return db
		.select({
			id: storyCollections.collectionId,
			slug: collectionI18n.slug,
			name: collectionI18n.name,
		})
		.from(storyCollections)
		.innerJoin(collectionI18n, eq(collectionI18n.collectionId, storyCollections.collectionId))
		.where(and(eq(storyCollections.storyId, storyId), eq(collectionI18n.lang, lang)))
		.orderBy(asc(collectionI18n.name));
}

/**
 * Related stories for a story page: published stories of the same
 * collections in the language, the current story excluded, deduplicated by
 * id, capped at {@link RELATED_STORIES_CAP}. Uses the query layer's
 * collection listing (published-only, restrictions included) — no new SQL.
 */
async function relatedStories(
	db: Db,
	lang: string,
	storyId: string,
	memberships: Array<{ id: string }>,
): Promise<StoryPage["related"]> {
	const byId = new Map<string, StoryPage["related"][number]>();
	for (const membership of memberships) {
		const entries = await getCollectionStories(db, membership.id, lang);
		for (const entry of entries) {
			if (entry.story.id === storyId || byId.has(entry.story.id)) {
				continue;
			}
			byId.set(entry.story.id, {
				slug: entry.i18n.slug,
				title: entry.i18n.title,
				summary: entry.i18n.summary,
				type: entry.story.type,
				ageMin: entry.story.ageMin,
				ageMax: entry.story.ageMax,
				totalMinutes: entry.totalMinutes,
				coverVersion: entry.i18n.coverVersion,
				coverAlt: entry.i18n.coverAlt,
			});
			if (byId.size >= RELATED_STORIES_CAP) {
				return [...byId.values()];
			}
		}
	}
	return [...byId.values()];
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
	/**
	 * Tonight's tale playable in place (refine-bedtime-ritual decision 1), or
	 * null without a ready narration. Refreshed by the same tags: publish
	 * always revalidates `catalog:<lang>`.
	 */
	tonightsPlayback: TonightPlayback | null;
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
			const tonightsPlayback = tonightsStory
				? tonightPlayback(await getStoryEpisodes(db, tonightsStory.story, lang))
				: null;
			return { tonightsStory, highlights, tonightsPlayback };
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
	/**
	 * The hub's language versions that are indexable (at least one listed
	 * member in that language) — its hreflang cluster, per-language slugs.
	 */
	siblings: Array<{ lang: string; slug: string }>;
};

/**
 * Cached hub for a collection's per-language slug. The uncached prelude
 * resolves the collection AND its current member ids (part of the tag set —
 * an id-only query, not the full listing); the cached function re-resolves
 * everything. Wrapped in React `cache()` so generateMetadata and the page
 * share one prelude per request.
 */
export const getCollectionPage = cache(loadCollectionPage);

async function loadCollectionPage(lang: string, slug: string): Promise<CollectionPage | null> {
	const db = await getDbAsync();
	const found = await getCollectionBySlug(db, lang, slug);
	if (!found) {
		return null;
	}
	const memberIds = await listCollectionMemberIds(db, found.collection.id, lang);
	const getCachedCollectionPage = unstable_cache(
		async (): Promise<CollectionPage | null> => {
			const freshDb = await getDbAsync();
			const fresh = await getCollectionBySlug(freshDb, lang, slug);
			if (!fresh) {
				return null;
			}
			const [stories, siblings] = await Promise.all([
				getCollectionStories(freshDb, fresh.collection.id, lang),
				listCollectionVersionLangs(freshDb, fresh.collection.id),
			]);
			return { collection: fresh.collection, i18n: fresh.i18n, stories, siblings };
		},
		["collection-page", lang, slug],
		{ tags: collectionTags(lang, memberIds) },
	);
	return getCachedCollectionPage();
}
