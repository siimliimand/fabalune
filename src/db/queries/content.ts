/**
 * The typed query layer — the single read surface for content
 * (add-content-model design decision 5). Story by language and slug, a story
 * with its ordered episodes and the free/paid boundary, the catalog listing
 * with its filters, collections with their stories, and the per-story cast.
 *
 * Publication states, market restrictions and the free-chapters boundary are
 * applied IN SQL, not in JavaScript, so one D1 round trip returns exactly the
 * servable rows — D1 round trips are the latency budget on Workers. Pages
 * must not bypass this module with raw drizzle calls; `add-story-pages` will
 * consume these functions through its cache wrappers.
 *
 * Every function takes the `Db` instance as its first argument (the caller
 * resolves it from the request context), which also lets the Workers-runtime
 * tests inject their own database — the same seam as `handleStream`.
 *
 * Relative imports only: this module runs in the Workers-runtime vitest
 * project, whose in-workerd resolver does not apply tsconfig path aliases
 * (see the note in src/lib/stream.ts).
 */

import { and, asc, eq, gte, inArray, lte, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import {
	type AudioAsset,
	audioAssets,
	type Chapter,
	type ChapterI18n,
	type Collection,
	type CollectionI18n,
	chapterI18n,
	chapters,
	collectionI18n,
	collections,
	type Story,
	type StoryI18n,
	stories,
	storyCast,
	storyCollections,
	storyI18n,
	storyRestrictions,
	type Voice,
	voices,
} from "../../db/schema";
import type { AudioStatus, StoryI18nStatus, StoryType } from "../../db/schema/vocabulary";
import { isStoryType } from "../../db/schema/vocabulary";
import { LENGTH_BUCKET_THRESHOLDS, type LengthBucket } from "../../lib/length-buckets";

/** The only statuses visitor-facing queries serve (design decision 2). */
const PUBLISHED = "published" satisfies StoryI18nStatus;
const BETA = "beta" satisfies StoryI18nStatus;
const AUDIO_READY = "ready" satisfies AudioStatus;

/**
 * Length-bucket thresholds (design decision 5) live in a pure module shared
 * with the client-side catalog filter; re-exported here for server callers.
 */
export { LENGTH_BUCKET_THRESHOLDS, type LengthBucket };

const SHORT_MAX_MINUTES = LENGTH_BUCKET_THRESHOLDS.shortMaxMinutes;
const MEDIUM_MAX_MINUTES = LENGTH_BUCKET_THRESHOLDS.mediumMaxMinutes;

/**
 * SQL predicate: the story is not restricted in `lang` at `now`
 * (content-catalog "Per-market restrictions"). Must only be used in queries
 * whose FROM/JOIN carries the `stories` table. Exported for the query
 * layer's sibling modules with the same listing discipline (the digest
 * selection in email.ts) — one source for the market rule.
 *
 * `lang` is a bound value OR a column (e.g. `storyI18n.lang`), so a query
 * over several language versions applies each row's own market.
 */
export function visibleInMarket(lang: string | SQLWrapper, now: number): SQL {
	return sql`NOT EXISTS (
		SELECT 1 FROM ${storyRestrictions}
		WHERE ${storyRestrictions.storyId} = ${stories.id}
			AND ${storyRestrictions.lang} = ${lang}
			AND ${storyRestrictions.restrictedUntil} > ${now}
	)`;
}

/**
 * The ids of the stories servable in a language listing (both statuses
 * published, unrestricted in that market) as a SUBQUERY — callers filter
 * related rows with `inArray(column, subquery)` instead of binding one
 * parameter per story id, which would hit D1's 100-bound-parameter ceiling
 * once the catalog grows (a fixed handful of parameters, any catalog size).
 */
function listedStoryIds(db: Db, lang: string, now: number, extra: SQL[] = []) {
	return db
		.select({ id: stories.id })
		.from(storyI18n)
		.innerJoin(stories, eq(stories.id, storyI18n.storyId))
		.where(
			and(
				eq(storyI18n.lang, lang),
				eq(stories.status, PUBLISHED),
				eq(storyI18n.status, PUBLISHED),
				visibleInMarket(lang, now),
				...extra,
			),
		);
}

/**
 * SQL predicate over a `collection_i18n` row: the hub has at least one
 * member story published and market-visible in the hub's OWN language. A
 * hub without one is an empty page — never in the sitemap, never an
 * hreflang alternate (and the page itself is noindex).
 */
function hubHasListedMember(now: number): SQL {
	return sql`EXISTS (
		SELECT 1 FROM ${storyCollections}
		JOIN ${storyI18n} ON ${storyI18n.storyId} = ${storyCollections.storyId}
		JOIN ${stories} ON ${stories.id} = ${storyCollections.storyId}
		WHERE ${storyCollections.collectionId} = ${collectionI18n.collectionId}
			AND ${storyI18n.lang} = ${collectionI18n.lang}
			AND ${stories.status} = ${PUBLISHED}
			AND ${storyI18n.status} = ${PUBLISHED}
			AND ${visibleInMarket(collectionI18n.lang, now)}
	)`;
}

/** Options shared by the story-resolution functions. */
export type GetStoryOptions = {
	/**
	 * Pipeline/admin escape hatch (design decision 2): with this flag, draft
	 * and beta language versions are returned and market restrictions are
	 * ignored, so the pipeline can work on what it may not yet publish.
	 * Without it (the default), only `published` versions in unrestricted
	 * markets are visible — draft and beta never leak.
	 */
	includeUnpublished?: boolean;
	/**
	 * Detail-page mode (add-story-pages design decision 7): also serve `beta`
	 * language versions in unrestricted markets. The localization spec makes
	 * beta versions visitable — with a visible beta label and noindex — while
	 * `draft` stays unreachable and every LISTING keeps serving published
	 * versions only (catalog/home/collection specs). The status boundary is
	 * still applied in SQL, so one round trip returns exactly the servable
	 * rows.
	 */
	includeBeta?: boolean;
	/** Clock override for tests; defaults to `Date.now()`. */
	now?: number;
};

export type FoundStory = { story: Story; i18n: StoryI18n };

/**
 * One story language version by (lang, slug), published-only by default.
 * Returns null when the version does not exist or is not servable in that
 * market — the caller turns null into a 404.
 */
export async function getStoryBySlug(
	db: Db,
	lang: string,
	slug: string,
	opts: GetStoryOptions = {},
): Promise<FoundStory | null> {
	const now = opts.now ?? Date.now();
	const filters = [eq(storyI18n.lang, lang), eq(storyI18n.slug, slug)];
	if (!opts.includeUnpublished) {
		// Beta versions join the published ones only on the explicit
		// detail-page mode; the default never leaks them.
		const statuses: StoryI18nStatus[] = opts.includeBeta ? [PUBLISHED, BETA] : [PUBLISHED];
		filters.push(
			eq(stories.status, PUBLISHED),
			inArray(storyI18n.status, statuses),
			visibleInMarket(lang, now),
		);
	}
	const [row] = await db
		.select({ story: stories, i18n: storyI18n })
		.from(storyI18n)
		.innerJoin(stories, eq(stories.id, storyI18n.storyId))
		.where(and(...filters))
		// (lang, slug) is unique in story_i18n; limit(1) is belt and braces.
		.limit(1);
	return row ?? null;
}

export type StoryEpisode = {
	chapter: Chapter;
	i18n: ChapterI18n;
	/** The newest `ready` audio asset of this chapter language version, or null. */
	audio: AudioAsset | null;
	/**
	 * The free/paid boundary from `stories.free_chapters`, applied in SQL
	 * alongside the row: a tale is fully free; a book's chapters
	 * 1..free_chapters are free. The same rule as `isFreeChapter`
	 * (src/lib/entitlement.ts), which the stream handler enforces per request.
	 */
	isFree: boolean;
};

/**
 * Ordered episodes of one story in a language: chapters by number ascending,
 * each with its language version (chapters without a row in the requested
 * language are skipped) and the newest `ready` audio attached. The ready
 * audio rows are fetched in a second query; picking the newest per chapter
 * version reduces the already-filtered rows.
 */
export async function getStoryEpisodes(
	db: Db,
	story: Pick<Story, "id" | "type" | "freeChapters">,
	lang: string,
): Promise<StoryEpisode[]> {
	const episodeQuery = db
		.select({
			chapter: chapters,
			i18n: chapterI18n,
			// SQLite answers 1/0; normalized to a boolean below.
			isFree:
				sql<number>`CASE WHEN ${stories.type} = 'tale' THEN 1 ELSE CASE WHEN ${chapters.number} <= ${stories.freeChapters} THEN 1 ELSE 0 END END`.as(
					"is_free",
				),
		})
		.from(chapters)
		.innerJoin(stories, eq(stories.id, chapters.storyId))
		.innerJoin(chapterI18n, and(eq(chapterI18n.chapterId, chapters.id), eq(chapterI18n.lang, lang)))
		.where(eq(chapters.storyId, story.id))
		.orderBy(asc(chapters.number));

	const readyAudioQuery = db
		.select({ asset: audioAssets })
		.from(audioAssets)
		.innerJoin(chapterI18n, eq(chapterI18n.id, audioAssets.chapterI18nId))
		.innerJoin(chapters, eq(chapters.id, chapterI18n.chapterId))
		.where(
			and(
				eq(chapters.storyId, story.id),
				eq(chapterI18n.lang, lang),
				eq(audioAssets.status, AUDIO_READY),
			),
		);

	// Two sequential queries, deliberately NOT db.batch(): the D1 batch decoder
	// of drizzle-orm 0.45.4 drops the last selected field when it is a raw
	// `sql` fragment (the is_free CASE), which would silently lose the
	// boundary. Verified against the installed version — revisit if drizzle
	// fixes the batch mapping.
	const episodeRows = await episodeQuery;
	const audioRows = await readyAudioQuery;

	// Regenerating narration inserts a new row with the next version; keep the
	// newest ready one per chapter language version.
	const newestAudio = new Map<string, AudioAsset>();
	for (const { asset } of audioRows) {
		const current = newestAudio.get(asset.chapterI18nId);
		if (!current || asset.version > current.version) {
			newestAudio.set(asset.chapterI18nId, asset);
		}
	}

	return episodeRows.map((row) => ({
		chapter: row.chapter,
		i18n: row.i18n,
		audio: newestAudio.get(row.i18n.id) ?? null,
		isFree: row.isFree === 1,
	}));
}

export type StoryDetail = FoundStory & { episodes: StoryEpisode[] };

/**
 * One story language version with its ordered episodes — the full page data
 * (story, then episodes + audio).
 */
export async function getStoryDetail(
	db: Db,
	lang: string,
	slug: string,
	opts: GetStoryOptions = {},
): Promise<StoryDetail | null> {
	const found = await getStoryBySlug(db, lang, slug, opts);
	if (!found) {
		return null;
	}
	const episodes = await getStoryEpisodes(db, found.story, lang);
	return { ...found, episodes };
}

/** Filters of the catalog listing; every filter is optional and conjunctive. */
export type CatalogFilters = {
	/** Only this story type ("tale" or "book"). */
	type?: StoryType;
	/** Only stories that are members of the collection with this per-language slug. */
	collectionSlug?: string;
	/**
	 * Requested age window: a story matches when its recommended bracket
	 * [age_min, age_max] overlaps the window (a story for 4–8 shows under a
	 * 6–9 filter).
	 */
	ageMin?: number;
	ageMax?: number;
	/** Only stories whose summed est_minutes lands in this bucket. */
	lengthBucket?: LengthBucket;
	/** Same escape hatch as {@link GetStoryOptions.includeUnpublished}. */
	includeUnpublished?: boolean;
	/** Clock override for tests; defaults to `Date.now()`. */
	now?: number;
};

export type CatalogEntry = FoundStory & {
	/**
	 * The story's displayed listening minutes in this language: per chapter,
	 * the finished narration's minutes or else its est_minutes, summed
	 * (refine-bedtime-ritual design decision 7). Null when no chapter version
	 * in the language has either — such stories never match a length bucket.
	 */
	totalMinutes: number | null;
};

/**
 * Displayed minutes of one chapter version (refine-bedtime-ritual design
 * decision 7, content-catalog "Displayed story length"): the finished
 * narration's length when one exists, rounded to the nearest minute and never
 * 0; otherwise the text estimate. The SQL in {@link totalMinutesInLang}
 * computes exactly this per chapter.
 */
export function displayMinutes(durationS: number | null, estMinutes: number | null): number | null {
	if (durationS !== null && durationS > 0) {
		return Math.max(1, Math.floor((durationS + 30) / 60));
	}
	return estMinutes;
}

/**
 * The SQL fragment summing a story's displayed minutes in one language: per
 * chapter version, the newest READY master's minutes (integer arithmetic:
 * round-to-nearest, at least 1) or, without one, its est_minutes. Every
 * listing (cards, tonight's story, related stories, the length filter) reads
 * this one fragment, so lengths agree with the audio everywhere.
 */
function totalMinutesInLang(
	lang: string,
	storyId: SQL | typeof stories.id = stories.id,
): SQL<number | null> {
	return sql<number | null>`(
		SELECT SUM(COALESCE(
			(
				SELECT MAX(1, (${audioAssets.durationS} + 30) / 60)
				FROM ${audioAssets}
				WHERE ${audioAssets.chapterI18nId} = ${chapterI18n.id}
					AND ${audioAssets.status} = ${AUDIO_READY}
				ORDER BY ${audioAssets.version} DESC
				LIMIT 1
			),
			${chapterI18n.estMinutes}
		))
		FROM ${chapterI18n}
		JOIN ${chapters} ON ${chapters.id} = ${chapterI18n.chapterId}
		WHERE ${chapters.storyId} = ${storyId} AND ${chapterI18n.lang} = ${lang}
	)`;
}

/** The SQL predicate of one length bucket; null totals never match. */
function lengthBucketPredicate(bucket: LengthBucket, total: SQL<number | null>): SQL {
	switch (bucket) {
		case "short":
			return sql`${total} < ${SHORT_MAX_MINUTES}`;
		case "medium":
			return sql`${total} >= ${SHORT_MAX_MINUTES} AND ${total} <= ${MEDIUM_MAX_MINUTES}`;
		case "long":
			return sql`${total} > ${MEDIUM_MAX_MINUTES}`;
	}
}

/**
 * The catalog listing for one language: published stories with their
 * per-language metadata, filters applied in SQL (type, collection membership,
 * age overlap, length bucket), market restrictions included.
 */
export async function listCatalog(
	db: Db,
	lang: string,
	filters: CatalogFilters = {},
): Promise<CatalogEntry[]> {
	return catalogRows(db, lang, filters);
}

/**
 * The published stories of one collection in a language, same shape and
 * rules as {@link listCatalog} (content-catalog "Collections").
 */
export async function getCollectionStories(
	db: Db,
	collectionId: string,
	lang: string,
	opts: GetStoryOptions = {},
): Promise<CatalogEntry[]> {
	return catalogRows(
		db,
		lang,
		{ includeUnpublished: opts.includeUnpublished, now: opts.now },
		{
			collectionId,
		},
	);
}

/** Shared implementation of the catalog-shaped queries. */
async function catalogRows(
	db: Db,
	lang: string,
	filters: CatalogFilters,
	membership?: { collectionId: string },
	ranking?: { excludeId: string; orderBy: SQL[]; limit: number },
): Promise<CatalogEntry[]> {
	const now = filters.now ?? Date.now();
	const totalMinutes = totalMinutesInLang(lang);
	const where: SQL[] = [];

	if (!filters.includeUnpublished) {
		where.push(
			sql`${stories.status} = ${PUBLISHED}`,
			sql`${storyI18n.status} = ${PUBLISHED}`,
			visibleInMarket(lang, now),
		);
	}
	if (filters.type) {
		where.push(sql`${stories.type} = ${filters.type}`);
	}
	if (filters.collectionSlug !== undefined) {
		where.push(sql`EXISTS (
			SELECT 1 FROM ${storyCollections}
			JOIN ${collectionI18n} ON ${collectionI18n.collectionId} = ${storyCollections.collectionId}
			WHERE ${storyCollections.storyId} = ${stories.id}
				AND ${collectionI18n.lang} = ${lang}
				AND ${collectionI18n.slug} = ${filters.collectionSlug}
		)`);
	}
	if (membership) {
		where.push(sql`EXISTS (
			SELECT 1 FROM ${storyCollections}
			WHERE ${storyCollections.storyId} = ${stories.id}
				AND ${storyCollections.collectionId} = ${membership.collectionId}
		)`);
	}
	if (ranking) {
		where.push(sql`${stories.id} <> ${ranking.excludeId}`);
	}
	if (filters.ageMin !== undefined) {
		where.push(gte(stories.ageMax, filters.ageMin));
	}
	if (filters.ageMax !== undefined) {
		where.push(lte(stories.ageMin, filters.ageMax));
	}
	if (filters.lengthBucket) {
		where.push(lengthBucketPredicate(filters.lengthBucket, totalMinutes));
	}

	const query = db
		.select({ story: stories, i18n: storyI18n, totalMinutes })
		.from(storyI18n)
		.innerJoin(stories, eq(stories.id, storyI18n.storyId))
		.where(and(eq(storyI18n.lang, lang), ...where));
	const rows = await (ranking
		? query.orderBy(...ranking.orderBy, asc(storyI18n.title)).limit(ranking.limit)
		: query.orderBy(asc(storyI18n.title)));

	return rows.map((row) => ({ ...row, totalMinutes: row.totalMinutes ?? null }));
}

/** The facts a similarity ranking compares against (the story page's own story). */
export type SimilarityTarget = {
	id: string;
	ageMin: number;
	ageMax: number;
	originalAuthor: string | null;
	sourceCollection: string;
};

/**
 * Similar published stories in a language (seo-discovery "Internal linking"),
 * one ranked query: shared editorial collection first, then the same
 * original author or source anthology, then an overlapping age bracket, then
 * the nearest displayed length, then the title. The story itself is
 * excluded; market restrictions and publication rules are the catalog's, so
 * a draft, beta or restricted version is never offered. Every story page
 * with at least one other published story in the language gets a result.
 */
export async function listSimilarStories(
	db: Db,
	target: SimilarityTarget,
	lang: string,
	limit: number,
	now?: number,
): Promise<CatalogEntry[]> {
	const sharedCollection = sql`CASE WHEN EXISTS (
		SELECT 1 FROM ${storyCollections} AS mine
		JOIN ${storyCollections} AS theirs ON theirs.collection_id = mine.collection_id
		WHERE mine.story_id = ${stories.id} AND theirs.story_id = ${target.id}
	) THEN 8 ELSE 0 END`;
	const sameOrigin = sql`CASE
		WHEN ${target.originalAuthor} IS NOT NULL AND ${stories.originalAuthor} = ${target.originalAuthor} THEN 4
		WHEN ${stories.sourceCollection} = ${target.sourceCollection} THEN 3
		ELSE 0 END`;
	const ageOverlap = sql`CASE WHEN ${stories.ageMin} <= ${target.ageMax} AND ${stories.ageMax} >= ${target.ageMin} THEN 2 ELSE 0 END`;
	const lengthGap = sql`ABS(
		COALESCE(${totalMinutesInLang(lang)}, 0) - COALESCE(${totalMinutesInLang(lang, sql`${target.id}`)}, 0)
	)`;
	return catalogRows(db, lang, { now }, undefined, {
		excludeId: target.id,
		orderBy: [
			sql`(${sharedCollection} + ${sameOrigin} + ${ageOverlap}) DESC`,
			sql`${lengthGap} ASC`,
		],
		limit,
	});
}

/**
 * A story's collection memberships in a language: per-language slug and
 * display name plus the collection id (hub links on the story page).
 */
export async function getStoryCollections(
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

export type ListedCollection = { collection: Collection; i18n: CollectionI18n };

/** All collections carrying display data in the language, by name. */
export async function listCollections(db: Db, lang: string): Promise<ListedCollection[]> {
	return db
		.select({ collection: collections, i18n: collectionI18n })
		.from(collectionI18n)
		.innerJoin(collections, eq(collections.id, collectionI18n.collectionId))
		.where(eq(collectionI18n.lang, lang))
		.orderBy(asc(collectionI18n.name));
}

/**
 * Resolve a collection by its per-language slug (content-catalog
 * "Collections": exactly one collection per (lang, slug) — the unique index
 * on `collection_i18n(lang, slug)` guarantees it).
 */
export async function getCollectionBySlug(
	db: Db,
	lang: string,
	slug: string,
): Promise<ListedCollection | null> {
	const [row] = await db
		.select({ collection: collections, i18n: collectionI18n })
		.from(collectionI18n)
		.innerJoin(collections, eq(collections.id, collectionI18n.collectionId))
		.where(and(eq(collectionI18n.lang, lang), eq(collectionI18n.slug, slug)))
		.limit(1);
	return row ?? null;
}

export type CastMember = { character: string; voice: Voice };

/** The cast of one story and language, joined to the voices, by character. */
export async function getStoryCast(db: Db, storyId: string, lang: string): Promise<CastMember[]> {
	return db
		.select({ character: storyCast.character, voice: voices })
		.from(storyCast)
		.innerJoin(voices, eq(voices.id, storyCast.voiceId))
		.where(and(eq(storyCast.storyId, storyId), eq(storyCast.lang, lang)))
		.orderBy(asc(storyCast.character));
}

// ---------------------------------------------------------------------------
// SEO helpers (add-seo-base tasks 1.3, design decisions 2 and 4) — published
// sibling versions for hreflang clusters and the indexable-page set for the
// per-language sitemaps. Same visibility rules as the listing queries:
// published-only, applied in SQL.
// ---------------------------------------------------------------------------

/** One published language version of a story: its lang and address slug. */
export type StoryVersionLang = { lang: string; slug: string };

/**
 * The published sibling versions of a story — the story's own version in
 * every language whose `story_i18n` row is published while the master row is
 * published. This is the hreflang cluster of a story page (localization
 * "Alternate-language links"); a beta or draft sibling is never advertised.
 * The current page's own (lang, slug) IS part of the result (hreflang self).
 * Market restrictions apply PER SIBLING LANGUAGE: a version restricted in
 * its market 404s there (getStoryBySlug applies the same predicate), so it
 * must never be advertised — not in hreflang, "Also in" or the sitemap.
 */
export async function listStoryVersionLangs(
	db: Db,
	storyId: string,
	opts: { now?: number } = {},
): Promise<StoryVersionLang[]> {
	const now = opts.now ?? Date.now();
	return db
		.select({ lang: storyI18n.lang, slug: storyI18n.slug })
		.from(storyI18n)
		.innerJoin(stories, eq(stories.id, storyI18n.storyId))
		.where(
			and(
				eq(storyI18n.storyId, storyId),
				eq(stories.status, PUBLISHED),
				eq(storyI18n.status, PUBLISHED),
				visibleInMarket(storyI18n.lang, now),
			),
		)
		.orderBy(asc(storyI18n.lang));
}

/**
 * The chapter numbers of a story per language — every chapter whose
 * language version exists (the same rule that resolves an episode page,
 * see getStoryEpisodes). Episode pages build their hreflang cluster from
 * it: a sibling is advertised only where it has the same chapter.
 */
export async function listStoryChapterLangs(
	db: Db,
	storyId: string,
): Promise<Array<{ lang: string; number: number }>> {
	return db
		.select({ lang: chapterI18n.lang, number: chapters.number })
		.from(chapters)
		.innerJoin(chapterI18n, eq(chapterI18n.chapterId, chapters.id))
		.where(eq(chapters.storyId, storyId))
		.orderBy(asc(chapterI18n.lang), asc(chapters.number));
}

/** A published story in a language, as the sitemap needs it (decision 4). */
export type IndexableStory = {
	storyId: string;
	slug: string;
	type: StoryType;
	/** The language version's last publish (master row's update time when unset) — the sitemap `lastmod` (ms epoch). */
	updatedAt: number;
	/** Chapter numbers whose language version exists (episode addresses). */
	chapterNumbers: number[];
	/** The story version's published `cover_version`, or null (no cover). */
	coverVersion: number | null;
	/** Episode number → published `cover_version`, only for episodes with an own cover. */
	chapterCoverVersions: Record<number, number>;
	/** The story's published versions — the sitemap's alternates cluster. */
	versions: StoryVersionLang[];
};

/** A collection hub in a language, as the sitemap needs it. */
export type IndexableHub = { slug: string; createdAt: number };

export type IndexablePages = { stories: IndexableStory[]; hubs: IndexableHub[] };

/**
 * Every published, indexable page of one language in one round-trip set:
 * the stories (with their chapter numbers and published version cluster) and
 * the collection hubs. Beta and draft versions never appear — the published
 * filters are the same SQL the catalog listing applies, market restrictions
 * included. The sitemap route calls this per request (decision 4: dynamic,
 * no cache wiring).
 */
export async function listIndexablePages(
	db: Db,
	lang: string,
	opts: { now?: number } = {},
): Promise<IndexablePages> {
	const now = opts.now ?? Date.now();
	const storyRows = await db
		.select({
			storyId: stories.id,
			slug: storyI18n.slug,
			type: stories.type,
			// The language version's own last publish, else the master row's.
			updatedAt: sql<number>`COALESCE(${storyI18n.updatedAt}, ${stories.updatedAt})`,
			coverVersion: storyI18n.coverVersion,
		})
		.from(storyI18n)
		.innerJoin(stories, eq(stories.id, storyI18n.storyId))
		.where(
			and(
				eq(storyI18n.lang, lang),
				eq(stories.status, PUBLISHED),
				eq(storyI18n.status, PUBLISHED),
				visibleInMarket(lang, now),
			),
		)
		.orderBy(asc(storyI18n.title));

	if (storyRows.length === 0) {
		// Hubs still resolve without stories — fetch them before returning.
		const hubs = await listIndexableHubs(db, lang, now);
		return { stories: [], hubs };
	}

	// The follow-up queries select by the SAME filters as a subquery, not by
	// a bound list of ids (D1's 100-parameter ceiling).
	const [chapterRows, versionRows, hubs] = await Promise.all([
		db
			.select({
				storyId: chapters.storyId,
				number: chapters.number,
				coverVersion: chapterI18n.coverVersion,
			})
			.from(chapters)
			.innerJoin(chapterI18n, eq(chapterI18n.chapterId, chapters.id))
			.where(
				and(inArray(chapters.storyId, listedStoryIds(db, lang, now)), eq(chapterI18n.lang, lang)),
			)
			.orderBy(asc(chapters.number)),
		db
			.select({ storyId: storyI18n.storyId, lang: storyI18n.lang, slug: storyI18n.slug })
			.from(storyI18n)
			.innerJoin(stories, eq(stories.id, storyI18n.storyId))
			.where(
				and(
					inArray(storyI18n.storyId, listedStoryIds(db, lang, now)),
					eq(stories.status, PUBLISHED),
					eq(storyI18n.status, PUBLISHED),
					// Each sibling in its OWN market (a restricted one 404s).
					visibleInMarket(storyI18n.lang, now),
				),
			)
			.orderBy(asc(storyI18n.lang)),
		listIndexableHubs(db, lang, now),
	]);

	const chaptersByStory = new Map<string, number[]>();
	const chapterCoversByStory = new Map<string, Record<number, number>>();
	for (const row of chapterRows) {
		if (row.coverVersion !== null) {
			const covers = chapterCoversByStory.get(row.storyId) ?? {};
			covers[row.number] = row.coverVersion;
			chapterCoversByStory.set(row.storyId, covers);
		}
		const list = chaptersByStory.get(row.storyId);
		if (list) {
			list.push(row.number);
		} else {
			chaptersByStory.set(row.storyId, [row.number]);
		}
	}
	const versionsByStory = new Map<string, StoryVersionLang[]>();
	for (const row of versionRows) {
		const list = versionsByStory.get(row.storyId);
		const version = { lang: row.lang, slug: row.slug };
		if (list) {
			list.push(version);
		} else {
			versionsByStory.set(row.storyId, [version]);
		}
	}

	return {
		stories: storyRows.map((row) => ({
			...row,
			type: asStoryType(row.type),
			chapterNumbers: chaptersByStory.get(row.storyId) ?? [],
			chapterCoverVersions: chapterCoversByStory.get(row.storyId) ?? {},
			versions: versionsByStory.get(row.storyId) ?? [],
		})),
		hubs,
	};
}

/**
 * One podcast-feed episode row (add-podcast-feed task 1.2, decisions 2–4): a
 * published tale version with its newest `ready` master. The pure serializer
 * (src/lib/seo/podcast-feed.ts) composes addresses from these.
 */
export type FeedItem = {
	storyId: string;
	slug: string;
	title: string;
	summary: string;
	/**
	 * The release instant (ms epoch): the version's `reviewed_at` — the
	 * moment it became publishable — falling back to the master row's
	 * `created_at`. Never `updated_at`: podcast apps treat pubDate as the
	 * release date, and an edit must not reshuffle the feed (decision 3).
	 */
	pubDate: number;
	durationSeconds: number;
	bytes: number;
	r2Key: string;
	/** The version's published `cover_version` (null = no published cover). */
	coverVersion: number | null;
};

/**
 * The podcast-feed episodes of one language: published TALES only — books
 * mix free and paid chapters, so a book would be partially paywalled inside
 * the feed (decision 2) — both statuses published, market restrictions
 * applied by the shared {@link visibleInMarket} predicate, each with its
 * newest `ready` audio version (a tale without a ready master is not an
 * episode). Ordered newest-first.
 */
export async function listFeedItems(
	db: Db,
	lang: string,
	opts: { now?: number } = {},
): Promise<FeedItem[]> {
	const now = opts.now ?? Date.now();
	const taleRows = await db
		.select({
			storyId: stories.id,
			slug: storyI18n.slug,
			title: storyI18n.title,
			summary: storyI18n.summary,
			reviewedAt: storyI18n.reviewedAt,
			createdAt: stories.createdAt,
			coverVersion: storyI18n.coverVersion,
		})
		.from(storyI18n)
		.innerJoin(stories, eq(stories.id, storyI18n.storyId))
		.where(
			and(
				eq(storyI18n.lang, lang),
				eq(stories.type, "tale"),
				eq(stories.status, PUBLISHED),
				eq(storyI18n.status, PUBLISHED),
				visibleInMarket(lang, now),
			),
		);
	if (taleRows.length === 0) {
		return [];
	}

	// The newest ready master per tale — the same two-query pattern as
	// getStoryEpisodes (a tale has exactly one chapter version per language).
	const audioRows = await db
		.select({ storyId: chapters.storyId, asset: audioAssets })
		.from(audioAssets)
		.innerJoin(chapterI18n, eq(chapterI18n.id, audioAssets.chapterI18nId))
		.innerJoin(chapters, eq(chapters.id, chapterI18n.chapterId))
		.where(
			and(
				// The tales above as a subquery, not a bound id list (D1's
				// 100-parameter ceiling).
				inArray(chapters.storyId, listedStoryIds(db, lang, now, [eq(stories.type, "tale")])),
				eq(chapterI18n.lang, lang),
				eq(audioAssets.status, AUDIO_READY),
			),
		);
	const newestByStory = new Map<string, AudioAsset>();
	for (const { storyId, asset } of audioRows) {
		const current = newestByStory.get(storyId);
		if (!current || asset.version > current.version) {
			newestByStory.set(storyId, asset);
		}
	}

	return taleRows
		.flatMap((row) => {
			const audio = newestByStory.get(row.storyId);
			if (!audio) {
				return [];
			}
			return [
				{
					storyId: row.storyId,
					slug: row.slug,
					title: row.title,
					summary: row.summary,
					pubDate: row.reviewedAt ?? row.createdAt,
					durationSeconds: audio.durationS,
					bytes: audio.bytes,
					r2Key: audio.r2Key,
					coverVersion: row.coverVersion,
				},
			];
		})
		.sort((a, b) => b.pubDate - a.pubDate);
}

/** Narrows the raw text column to the vocabulary union; fails loudly. */
function asStoryType(value: string): StoryType {
	if (!isStoryType(value)) {
		throw new Error(`unknown story type in database: ${value}`);
	}
	return value;
}

/**
 * The collection hubs of a language (slug + creation time for lastmod) —
 * only hubs with at least one listed member in the language; an empty hub
 * is not an indexable page.
 */
async function listIndexableHubs(db: Db, lang: string, now: number): Promise<IndexableHub[]> {
	return db
		.select({ slug: collectionI18n.slug, createdAt: collections.createdAt })
		.from(collectionI18n)
		.innerJoin(collections, eq(collections.id, collectionI18n.collectionId))
		.where(and(eq(collectionI18n.lang, lang), hubHasListedMember(now)))
		.orderBy(asc(collectionI18n.name));
}

/**
 * The language versions of a collection hub that are indexable pages: the
 * hub's per-language slug in every language where it has at least one
 * listed member (the hreflang cluster of a hub — per-language slugs differ,
 * so the addresses are not derivable from the current one).
 */
export async function listCollectionVersionLangs(
	db: Db,
	collectionId: string,
	opts: { now?: number } = {},
): Promise<Array<{ lang: string; slug: string }>> {
	const now = opts.now ?? Date.now();
	return db
		.select({ lang: collectionI18n.lang, slug: collectionI18n.slug })
		.from(collectionI18n)
		.where(and(eq(collectionI18n.collectionId, collectionId), hubHasListedMember(now)))
		.orderBy(asc(collectionI18n.lang));
}

/**
 * The ids of a collection's listed members in a language (published,
 * market-visible) — the same membership {@link getCollectionStories}
 * returns, without the per-row length computation. The hub's cache tags
 * need only these.
 */
export async function listCollectionMemberIds(
	db: Db,
	collectionId: string,
	lang: string,
	opts: { now?: number } = {},
): Promise<string[]> {
	const now = opts.now ?? Date.now();
	const rows = await listedStoryIds(db, lang, now, [
		sql`EXISTS (
			SELECT 1 FROM ${storyCollections}
			WHERE ${storyCollections.storyId} = ${stories.id}
				AND ${storyCollections.collectionId} = ${collectionId}
		)`,
	]);
	return rows.map((row) => row.id);
}

/**
 * A catalog entry with the story's collections in the language (per-language
 * slugs and display names) — the payload the catalog page's client-side
 * filter needs (add-story-pages task 3.2).
 */
export type CatalogEntryWithCollections = CatalogEntry & {
	collections: Array<{ slug: string; name: string }>;
};

/**
 * The catalog listing with each story's per-language collections aggregated
 * in (same rules as {@link listCatalog}: published, unrestricted, filters in
 * SQL, ordered by title; the query layer stays the single content read
 * surface — add-story-pages design decision 3). Stories without a collection
 * carry an empty array. The memberships ride in one extra query (selected by
 * subquery, never by a bound id list — D1's 100-parameter ceiling).
 */
export async function listCatalogWithCollections(
	db: Db,
	lang: string,
	filters: CatalogFilters = {},
): Promise<CatalogEntryWithCollections[]> {
	const entries = await catalogRows(db, lang, filters);
	if (entries.length === 0) {
		return [];
	}

	const memberships = await db
		.select({
			storyId: storyCollections.storyId,
			slug: collectionI18n.slug,
			name: collectionI18n.name,
		})
		.from(storyCollections)
		.innerJoin(collectionI18n, eq(collectionI18n.collectionId, storyCollections.collectionId))
		.where(
			and(
				// Every listed story of the language as a subquery (a superset of
				// a filtered listing — the map below keeps only the entries), not a
				// bound id list: D1 caps a statement at 100 parameters.
				filters.includeUnpublished
					? undefined
					: inArray(storyCollections.storyId, listedStoryIds(db, lang, filters.now ?? Date.now())),
				eq(collectionI18n.lang, lang),
			),
		)
		.orderBy(asc(collectionI18n.name));

	const byStory = new Map<string, Array<{ slug: string; name: string }>>();
	for (const membership of memberships) {
		const list = byStory.get(membership.storyId);
		if (list) {
			list.push({ slug: membership.slug, name: membership.name });
		} else {
			byStory.set(membership.storyId, [{ slug: membership.slug, name: membership.name }]);
		}
	}

	return entries.map((entry) => ({
		...entry,
		collections: byStory.get(entry.story.id) ?? [],
	}));
}
