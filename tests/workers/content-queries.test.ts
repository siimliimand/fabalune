/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	type GetStoryOptions,
	getCollectionBySlug,
	getCollectionStories,
	getStoryBySlug,
	getStoryCast,
	getStoryDetail,
	getStoryEpisodes,
	listCatalog,
	listCatalogWithCollections,
	listCollectionMemberIds,
	listCollections,
	listCollectionVersionLangs,
	listFeedItems,
	listIndexablePages,
	listStoryChapterLangs,
	listStoryVersionLangs,
} from "../../src/db/queries/content";
import * as schema from "../../src/db/schema";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (see tests/workers/migrations.test.ts).
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;

// Every test file gets isolated storage, so applying the migrations here is
// safe (same recipe as migrations.test.ts).
const db = drizzle(env.DB, { schema });

// "Today" for the tests: the de-restriction fixture runs until 2030, the
// expired one ended in 2020 — both far from any plausible run date.
const NOW = Date.parse("2026-06-01T00:00:00Z");
const FUTURE = Date.parse("2030-01-01T00:00:00Z");
const PAST = Date.parse("2020-01-01T00:00:00Z");
const TS = Date.parse("2026-01-01T00:00:00Z");

// ---------------------------------------------------------------------------
// Fixture ids (fixed, so the pre-insert cleanup keeps reruns idempotent)
// ---------------------------------------------------------------------------

const S = {
	tale: "cq-tale",
	book: "cq-book",
	medium: "cq-medium",
	beta: "cq-beta",
	draft: "cq-draft",
	restricted: "cq-restricted",
	edge: "cq-edge",
};
const C = {
	tale1: "cq-c-tale1",
	book1: "cq-c-book1",
	book2: "cq-c-book2",
	book3: "cq-c-book3",
	book4: "cq-c-book4",
	book5: "cq-c-book5",
	med1: "cq-c-med1",
	med2: "cq-c-med2",
	edge: "cq-c-edge",
};
const CI = {
	tale1: "cq-ci-tale1",
	book1: "cq-ci-book1",
	book2: "cq-ci-book2",
	book3: "cq-ci-book3",
	book4: "cq-ci-book4",
	book5: "cq-ci-book5",
	med1: "cq-ci-med1",
	med2: "cq-ci-med2",
	edge: "cq-ci-edge",
};
const A = {
	tale1v1: "cq-a-tale1-v1",
	tale1v2: "cq-a-tale1-v2",
	tale1v3: "cq-a-tale1-v3",
	book1v1: "cq-a-book1-v1",
};
const COL = { grimm: "cq-col-grimm", oz: "cq-col-oz" };
// Second membership of the tale, inserted (and removed again) by the
// listCatalogWithCollections describe below — separate id so the fixture
// above keeps its original shape for the earlier describes.
const COLX = { second: "cq-col-second" };
const V = { narrator: "cq-v-narrator", wolf: "cq-v-wolf" };

const ALL_STORY_IDS = Object.values(S);
const ALL_CHAPTER_IDS = Object.values(C);
const ALL_CHAPTER_I18N_IDS = Object.values(CI);
const ALL_AUDIO_IDS = Object.values(A);
const ALL_COLLECTION_IDS = Object.values(COL);
const ALL_VOICE_IDS = Object.values(V);

/**
 * est_minutes per chapter language version; the story totals these into the
 * length buckets: tale 4 (short), book 2+3+4+5+6 = 20 (long), medium
 * 3+5 = 8 (medium), edge 6 (the inclusive short/medium boundary).
 */
const EST_MINUTES: Record<string, number> = {
	[CI.tale1]: 4,
	[CI.book1]: 2,
	[CI.book2]: 3,
	[CI.book3]: 4,
	[CI.book4]: 5,
	[CI.book5]: 6,
	[CI.med1]: 3,
	[CI.med2]: 5,
	[CI.edge]: 6,
};

describe("content query layer (tasks 3.1-3.6)", () => {
	/** Fetches a fixture story through the layer; fails loudly when invisible. */
	async function mustGetStory(lang: string, slug: string, opts: GetStoryOptions = {}) {
		const found = await getStoryBySlug(db, lang, slug, { now: NOW, ...opts });
		if (!found) {
			throw new Error(`fixture story ${slug} (${lang}) not visible`);
		}
		return found;
	}

	/** Resolves a fixture collection; fails loudly when unresolved. */
	async function mustGetCollection(lang: string, slug: string) {
		const found = await getCollectionBySlug(db, lang, slug);
		if (!found) {
			throw new Error(`fixture collection ${slug} (${lang}) not found`);
		}
		return found;
	}

	beforeAll(async () => {
		await applyD1Migrations(env.DB, migrations);

		// Rerun safety: drop any fixture rows from earlier runs, child tables
		// first (no foreign keys, but keep the order for readability).
		await db.batch([
			db.delete(schema.audioAssets).where(inArray(schema.audioAssets.id, ALL_AUDIO_IDS)),
			db.delete(schema.chapterI18n).where(inArray(schema.chapterI18n.id, ALL_CHAPTER_I18N_IDS)),
			db.delete(schema.chapters).where(inArray(schema.chapters.id, ALL_CHAPTER_IDS)),
			db.delete(schema.storyCast).where(eq(schema.storyCast.storyId, S.tale)),
			db.delete(schema.storyRestrictions).where(eq(schema.storyRestrictions.storyId, S.restricted)),
			db
				.delete(schema.storyCollections)
				.where(inArray(schema.storyCollections.storyId, ALL_STORY_IDS)),
			db.delete(schema.storyI18n).where(inArray(schema.storyI18n.storyId, ALL_STORY_IDS)),
			db.delete(schema.stories).where(inArray(schema.stories.id, ALL_STORY_IDS)),
			db
				.delete(schema.collectionI18n)
				.where(inArray(schema.collectionI18n.collectionId, ALL_COLLECTION_IDS)),
			db.delete(schema.collections).where(inArray(schema.collections.id, ALL_COLLECTION_IDS)),
			db.delete(schema.voices).where(inArray(schema.voices.id, ALL_VOICE_IDS)),
		]);

		const storyValues = [
			{
				id: S.tale,
				type: "tale",
				originLang: "en",
				sourceCollection: "gutenberg",
				pdSourceRef: "x",
				pdNotes: "x",
				ageMin: 3,
				ageMax: 7,
				status: "published",
				createdAt: TS,
				updatedAt: TS,
			},
			{
				id: S.book,
				type: "book",
				originLang: "en",
				sourceCollection: "gutenberg",
				pdSourceRef: "x",
				pdNotes: "x",
				ageMin: 8,
				ageMax: 12,
				freeChapters: 3,
				status: "published",
				createdAt: TS,
				updatedAt: TS,
			},
			{
				id: S.medium,
				type: "book",
				originLang: "en",
				sourceCollection: "gutenberg",
				pdSourceRef: "x",
				pdNotes: "x",
				ageMin: 5,
				ageMax: 9,
				status: "published",
				createdAt: TS,
				updatedAt: TS,
			},
			{
				id: S.beta,
				type: "tale",
				originLang: "en",
				sourceCollection: "gutenberg",
				pdSourceRef: "x",
				pdNotes: "x",
				ageMin: 3,
				ageMax: 7,
				status: "published",
				createdAt: TS,
				updatedAt: TS,
			},
			{
				id: S.draft,
				type: "tale",
				originLang: "en",
				sourceCollection: "gutenberg",
				pdSourceRef: "x",
				pdNotes: "x",
				ageMin: 3,
				ageMax: 7,
				status: "draft",
				createdAt: TS,
				updatedAt: TS,
			},
			{
				id: S.restricted,
				type: "tale",
				originLang: "en",
				sourceCollection: "gutenberg",
				pdSourceRef: "x",
				pdNotes: "x",
				ageMin: 3,
				ageMax: 6,
				status: "published",
				createdAt: TS,
				updatedAt: TS,
			},
			{
				id: S.edge,
				type: "tale",
				originLang: "en",
				sourceCollection: "gutenberg",
				pdSourceRef: "x",
				pdNotes: "x",
				ageMin: 3,
				ageMax: 7,
				status: "published",
				createdAt: TS,
				updatedAt: TS,
			},
		];

		const i18n = (storyId: string, lang: string, slug: string, title: string, status: string) => ({
			storyId,
			lang,
			slug,
			title,
			summary: `${title} summary`,
			aboutMd: `${title} about`,
			status,
		});

		const chapterI18nValues = Object.entries(CI).map(([key, id]) => ({
			id,
			chapterId: C[key as keyof typeof C],
			lang: "en",
			title: `Chapter ${key}`,
			textMd: `Text of ${key}.`,
			estMinutes: EST_MINUTES[id],
			status: "published",
		}));

		await db.batch([
			db.insert(schema.stories).values(storyValues),
			db
				.insert(schema.storyI18n)
				.values([
					i18n(S.tale, "en", "q-tale", "Query Tale", "published"),
					i18n(S.book, "en", "q-book", "Query Book", "published"),
					i18n(S.medium, "en", "q-medium", "Query Medium", "published"),
					i18n(S.beta, "en", "q-beta", "Query Beta", "beta"),
					i18n(S.draft, "en", "q-draft", "Query Draft", "draft"),
					i18n(S.restricted, "en", "q-restricted", "Query Restricted", "published"),
					i18n(S.restricted, "de", "q-restricted-de", "Query Restricted DE", "published"),
					i18n(S.edge, "en", "q-edge", "Query Edge", "published"),
				]),
			db.insert(schema.chapters).values([
				{ id: C.tale1, storyId: S.tale, number: 1 },
				{ id: C.book1, storyId: S.book, number: 1 },
				{ id: C.book2, storyId: S.book, number: 2 },
				{ id: C.book3, storyId: S.book, number: 3 },
				{ id: C.book4, storyId: S.book, number: 4 },
				{ id: C.book5, storyId: S.book, number: 5 },
				{ id: C.med1, storyId: S.medium, number: 1 },
				{ id: C.med2, storyId: S.medium, number: 2 },
				{ id: C.edge, storyId: S.edge, number: 1 },
			]),
			db.insert(schema.chapterI18n).values(chapterI18nValues),
			db.insert(schema.audioAssets).values([
				{
					id: A.tale1v1,
					chapterI18nId: CI.tale1,
					version: 1,
					status: "ready",
					r2Key: "en/q-tale/tale-v1.mp3",
					bytes: 10,
					durationS: 60,
					contentType: "audio/mpeg",
				},
				{
					id: A.tale1v2,
					chapterI18nId: CI.tale1,
					version: 2,
					status: "ready",
					r2Key: "en/q-tale/tale-v2.mp3",
					bytes: 11,
					// 5:28 against a 4-minute estimate: the displayed length is 5
					// (refine-bedtime-ritual task 1.2).
					durationS: 328,
					contentType: "audio/mpeg",
				},
				{
					id: A.tale1v3,
					chapterI18nId: CI.tale1,
					version: 3,
					status: "generating",
					r2Key: "en/q-tale/tale-v3.mp3",
					bytes: 12,
					durationS: 60,
					contentType: "audio/mpeg",
				},
				{
					id: A.book1v1,
					chapterI18nId: CI.book1,
					version: 1,
					status: "ready",
					r2Key: "en/q-book/book-ch1.mp3",
					bytes: 13,
					// Matches the chapter's 2-minute estimate.
					durationS: 120,
					contentType: "audio/mpeg",
				},
			]),
			db.insert(schema.collections).values([
				{ id: COL.grimm, createdAt: TS },
				{ id: COL.oz, createdAt: TS },
			]),
			db.insert(schema.collectionI18n).values([
				{ collectionId: COL.grimm, lang: "en", slug: "q-grimm", name: "Brothers Grimm (EN)" },
				{ collectionId: COL.grimm, lang: "de", slug: "q-grimm-de", name: "Brüder Grimm" },
				{ collectionId: COL.oz, lang: "en", slug: "q-oz", name: "Oz Series" },
			]),
			db.insert(schema.storyCollections).values([
				{ storyId: S.tale, collectionId: COL.grimm },
				{ storyId: S.restricted, collectionId: COL.grimm },
				{ storyId: S.book, collectionId: COL.oz },
			]),
			db.insert(schema.voices).values([
				{
					id: V.narrator,
					provider: "seed",
					providerVoiceId: "narrator-en",
					lang: "en",
					displayName: "Seed Narrator",
				},
				{
					id: V.wolf,
					provider: "seed",
					providerVoiceId: "wolf-en",
					lang: "en",
					displayName: "Seed Wolf",
				},
			]),
			db.insert(schema.storyCast).values([
				{ storyId: S.tale, lang: "en", character: "Narrator", voiceId: V.narrator },
				{ storyId: S.tale, lang: "en", character: "Wolf", voiceId: V.wolf },
			]),
			db.insert(schema.storyRestrictions).values({
				storyId: S.restricted,
				lang: "de",
				restrictedUntil: FUTURE,
			}),
		]);
	});

	// -----------------------------------------------------------------------
	// 3.1 — story by language and slug
	// -----------------------------------------------------------------------

	describe("getStoryBySlug", () => {
		it("returns a published story by language and slug", async () => {
			const found = await getStoryBySlug(db, "en", "q-tale", { now: NOW });
			expect(found?.story.id).toBe(S.tale);
			expect(found?.story.type).toBe("tale");
			expect(found?.i18n.slug).toBe("q-tale");
			expect(found?.i18n.lang).toBe("en");
		});

		it("never leaks beta or draft versions on the default path", async () => {
			await expect(getStoryBySlug(db, "en", "q-beta", { now: NOW })).resolves.toBeNull();
			await expect(getStoryBySlug(db, "en", "q-draft", { now: NOW })).resolves.toBeNull();
		});

		it("returns draft and beta only through the explicit flag", async () => {
			const beta = await getStoryBySlug(db, "en", "q-beta", { includeUnpublished: true });
			expect(beta?.i18n.status).toBe("beta");
			const draft = await getStoryBySlug(db, "en", "q-draft", { includeUnpublished: true });
			expect(draft?.i18n.status).toBe("draft");
		});

		it("answers null for an unknown slug", async () => {
			await expect(getStoryBySlug(db, "en", "nope", { now: NOW })).resolves.toBeNull();
			await expect(getStoryBySlug(db, "de", "q-tale", { now: NOW })).resolves.toBeNull();
		});
	});

	// -----------------------------------------------------------------------
	// 3.2 — ordered episodes and the free/paid boundary
	// -----------------------------------------------------------------------

	describe("getStoryEpisodes", () => {
		it("covers the three-free-chapters book case of the access model", async () => {
			const book = await mustGetStory("en", "q-book");
			const episodes = await getStoryEpisodes(db, book.story, "en");
			expect(episodes.map((episode) => episode.chapter.number)).toEqual([1, 2, 3, 4, 5]);
			// free_chapters = 3: episodes 1-3 free, 4-5 paid.
			expect(episodes.map((episode) => episode.isFree)).toEqual([true, true, true, false, false]);
			expect(episodes.map((episode) => episode.i18n.estMinutes)).toEqual([2, 3, 4, 5, 6]);
			// Audio rides along where a ready asset exists.
			expect(episodes[0]?.audio?.id).toBe(A.book1v1);
			expect(episodes[1]?.audio).toBeNull();
		});

		it("makes a tale fully free and attaches the newest ready audio", async () => {
			const tale = await mustGetStory("en", "q-tale");
			const episodes = await getStoryEpisodes(db, tale.story, "en");
			expect(episodes).toHaveLength(1);
			expect(episodes[0]?.isFree).toBe(true);
			// v1 and v2 are ready (v3 still generating): the newest ready one wins.
			expect(episodes[0]?.audio?.id).toBe(A.tale1v2);
			expect(episodes[0]?.audio?.version).toBe(2);
		});

		it("skips chapters without a version in the requested language", async () => {
			// Every fixture chapter has an en version; the de tale story has no
			// chapters at all — its en episodes are the invariant under test via
			// a story the language does not cover: q-restricted-de has none.
			const de = await mustGetStory("de", "q-restricted-de", { includeUnpublished: true });
			const episodes = await getStoryEpisodes(db, de.story, "de");
			expect(episodes).toEqual([]);
		});
	});

	describe("getStoryDetail", () => {
		it("returns the story with its episodes in one call", async () => {
			const detail = await getStoryDetail(db, "en", "q-book", { now: NOW });
			expect(detail?.story.id).toBe(S.book);
			expect(detail?.episodes).toHaveLength(5);
			expect(detail?.episodes[2]?.isFree).toBe(true);
			expect(detail?.episodes[3]?.isFree).toBe(false);
		});
	});

	// -----------------------------------------------------------------------
	// 3.3 — catalog listing
	// -----------------------------------------------------------------------

	describe("listCatalog", () => {
		it("lists published stories by title, publication state applied in SQL", async () => {
			const entries = await listCatalog(db, "en", { now: NOW });
			expect(entries.map((entry) => entry.i18n.slug)).toEqual([
				"q-book",
				"q-edge",
				"q-medium",
				"q-restricted",
				"q-tale",
			]);
		});

		it("filters by type", async () => {
			const books = await listCatalog(db, "en", { type: "book", now: NOW });
			expect(books.map((entry) => entry.i18n.slug)).toEqual(["q-book", "q-medium"]);
			const tales = await listCatalog(db, "en", { type: "tale", now: NOW });
			expect(tales.map((entry) => entry.i18n.slug)).toEqual(["q-edge", "q-restricted", "q-tale"]);
		});

		it("filters by collection membership (per-language slug)", async () => {
			const grimm = await listCatalog(db, "en", { collectionSlug: "q-grimm", now: NOW });
			expect(grimm.map((entry) => entry.i18n.slug)).toEqual(["q-restricted", "q-tale"]);
			const oz = await listCatalog(db, "en", { collectionSlug: "q-oz", now: NOW });
			expect(oz.map((entry) => entry.i18n.slug)).toEqual(["q-book"]);
		});

		it("filters by age overlap", async () => {
			// Requested 8-12: book (8-12) matches, medium (5-9) overlaps, the
			// 3-7 tales do not (7 < 8).
			const entries = await listCatalog(db, "en", { ageMin: 8, ageMax: 12, now: NOW });
			expect(entries.map((entry) => entry.i18n.slug)).toEqual(["q-book", "q-medium"]);
		});

		it("buckets by summed est_minutes: under 6 / 6-10 / over 10", async () => {
			const short = await listCatalog(db, "en", { lengthBucket: "short", now: NOW });
			expect(short.map((entry) => entry.i18n.slug)).toEqual(["q-tale"]); // 5 (narration)
			const medium = await listCatalog(db, "en", { lengthBucket: "medium", now: NOW });
			expect(medium.map((entry) => entry.i18n.slug)).toEqual(["q-edge", "q-medium"]); // 6, 8 — 6 is the inclusive boundary
			const long = await listCatalog(db, "en", { lengthBucket: "long", now: NOW });
			expect(long.map((entry) => entry.i18n.slug)).toEqual(["q-book"]); // 20
		});

		it("carries the summed displayed minutes and null when no chapter has one", async () => {
			const entries = await listCatalog(db, "en", { now: NOW });
			const bySlug = new Map(entries.map((entry) => [entry.i18n.slug, entry]));
			// Chapter 1's 120 s master (2) + est 3+4+5+6 for the unnarrated rest.
			expect(bySlug.get("q-book")?.totalMinutes).toBe(20);
			// The NEWEST ready master (v2, 328 s → 5) wins over the 4-minute
			// estimate; the newer generating v3 is ignored.
			expect(bySlug.get("q-tale")?.totalMinutes).toBe(5);
			// No narration: the estimate stands.
			expect(bySlug.get("q-medium")?.totalMinutes).toBe(8);
			// q-restricted has no chapters at all.
			expect(bySlug.get("q-restricted")?.totalMinutes).toBeNull();
		});

		it("excludes stories unknown to the language", async () => {
			const de = await listCatalog(db, "de", { now: NOW });
			// The only de version is restricted (until 2030) — nothing is servable.
			expect(de).toEqual([]);
		});
	});

	// -----------------------------------------------------------------------
	// 3.4 — collections
	// -----------------------------------------------------------------------

	describe("collections", () => {
		it("lists collections with their per-language rows", async () => {
			const en = await listCollections(db, "en");
			expect(en.map((entry) => [entry.i18n.slug, entry.i18n.name])).toEqual([
				["q-grimm", "Brothers Grimm (EN)"],
				["q-oz", "Oz Series"],
			]);
			const de = await listCollections(db, "de");
			expect(de.map((entry) => [entry.i18n.slug, entry.i18n.name])).toEqual([
				["q-grimm-de", "Brüder Grimm"],
			]);
		});

		it("resolves a collection by its per-language slug, uniquely", async () => {
			const de = await getCollectionBySlug(db, "de", "q-grimm-de");
			expect(de?.collection.id).toBe(COL.grimm);
			expect(de?.i18n.name).toBe("Brüder Grimm");
			// Slugs are per-language: the de slug does not resolve in en.
			await expect(getCollectionBySlug(db, "en", "q-grimm-de")).resolves.toBeNull();
			await expect(getCollectionBySlug(db, "de", "q-grimm")).resolves.toBeNull();
		});

		it("lists a collection's published stories under its display name", async () => {
			const grimm = await mustGetCollection("en", "q-grimm");
			const stories = await getCollectionStories(db, grimm.collection.id, "en", { now: NOW });
			expect(stories.map((entry) => entry.i18n.slug)).toEqual(["q-restricted", "q-tale"]);
		});

		it("drops a story from the list when its membership is removed", async () => {
			await db
				.delete(schema.storyCollections)
				.where(
					and(
						eq(schema.storyCollections.storyId, S.tale),
						eq(schema.storyCollections.collectionId, COL.grimm),
					),
				);
			const grimm = await mustGetCollection("en", "q-grimm");
			const stories = await getCollectionStories(db, grimm.collection.id, "en", { now: NOW });
			expect(stories.map((entry) => entry.i18n.slug)).toEqual(["q-restricted"]);
			// Restore the membership for reruns of later tests in this file.
			await db.insert(schema.storyCollections).values({ storyId: S.tale, collectionId: COL.grimm });
		});
	});

	// -----------------------------------------------------------------------
	// 3.5 — market restrictions
	// -----------------------------------------------------------------------

	describe("restrictions", () => {
		it("hides a story restricted in a language until a future date", async () => {
			await expect(getStoryBySlug(db, "de", "q-restricted-de", { now: NOW })).resolves.toBeNull();
			await expect(getStoryDetail(db, "de", "q-restricted-de", { now: NOW })).resolves.toBeNull();
		});

		it("keeps the story visible in unaffected languages", async () => {
			const found = await getStoryBySlug(db, "en", "q-restricted", { now: NOW });
			expect(found?.story.id).toBe(S.restricted);
		});

		it("ignores restrictions on the explicit include-unpublished path", async () => {
			const found = await getStoryBySlug(db, "de", "q-restricted-de", { includeUnpublished: true });
			expect(found?.story.id).toBe(S.restricted);
		});

		it("serves the story again once the restriction has expired", async () => {
			await db
				.update(schema.storyRestrictions)
				.set({ restrictedUntil: PAST })
				.where(
					and(
						eq(schema.storyRestrictions.storyId, S.restricted),
						eq(schema.storyRestrictions.lang, "de"),
					),
				);
			const found = await getStoryBySlug(db, "de", "q-restricted-de", { now: NOW });
			expect(found?.story.id).toBe(S.restricted);
			// Restore the future restriction for reruns.
			await db
				.update(schema.storyRestrictions)
				.set({ restrictedUntil: FUTURE })
				.where(
					and(
						eq(schema.storyRestrictions.storyId, S.restricted),
						eq(schema.storyRestrictions.lang, "de"),
					),
				);
		});
	});

	// -----------------------------------------------------------------------
	// 3.6 — cast
	// -----------------------------------------------------------------------

	describe("getStoryCast", () => {
		it("joins the cast rows to their voices, per story and language", async () => {
			const cast = await getStoryCast(db, S.tale, "en");
			expect(cast.map((member) => [member.character, member.voice.displayName])).toEqual([
				["Narrator", "Seed Narrator"],
				["Wolf", "Seed Wolf"],
			]);
			expect(cast[0]?.voice.provider).toBe("seed");
			expect(cast[0]?.voice.providerVoiceId).toBe("narrator-en");
		});

		it("returns no cast for a language without cast rows", async () => {
			await expect(getStoryCast(db, S.tale, "de")).resolves.toEqual([]);
			await expect(getStoryCast(db, S.book, "en")).resolves.toEqual([]);
		});
	});

	// -----------------------------------------------------------------------
	// add-story-pages 2.1 — catalog with aggregated per-language collections
	// -----------------------------------------------------------------------

	describe("listCatalogWithCollections", () => {
		beforeAll(async () => {
			// Rerun safety for the extra membership + collection this describe adds.
			await db.batch([
				db
					.delete(schema.storyCollections)
					.where(eq(schema.storyCollections.collectionId, COLX.second)),
				db.delete(schema.collectionI18n).where(eq(schema.collectionI18n.collectionId, COLX.second)),
				db.delete(schema.collections).where(eq(schema.collections.id, COLX.second)),
			]);
			await db.batch([
				db.insert(schema.collections).values({ id: COLX.second, createdAt: TS }),
				db.insert(schema.collectionI18n).values({
					collectionId: COLX.second,
					lang: "en",
					slug: "q-second",
					// Name sorts before "Brothers Grimm (EN)" so the aggregation's
					// name ordering is observable.
					name: "Aardvark Anthology",
				}),
				db.insert(schema.storyCollections).values({ storyId: S.tale, collectionId: COLX.second }),
			]);
		});

		afterAll(async () => {
			// Restore the fixture shape for reruns of this file.
			await db.batch([
				db
					.delete(schema.storyCollections)
					.where(eq(schema.storyCollections.collectionId, COLX.second)),
				db.delete(schema.collectionI18n).where(eq(schema.collectionI18n.collectionId, COLX.second)),
				db.delete(schema.collections).where(eq(schema.collections.id, COLX.second)),
			]);
		});

		it("aggregates a story in two collections under both per-language rows", async () => {
			const entries = await listCatalogWithCollections(db, "en", { now: NOW });
			const bySlug = new Map(entries.map((entry) => [entry.i18n.slug, entry]));
			// Ordered by collection name: Aardvark < Brothers Grimm.
			expect(bySlug.get("q-tale")?.collections).toEqual([
				{ slug: "q-second", name: "Aardvark Anthology" },
				{ slug: "q-grimm", name: "Brothers Grimm (EN)" },
			]);
			expect(bySlug.get("q-book")?.collections).toEqual([{ slug: "q-oz", name: "Oz Series" }]);
		});

		it("carries an empty list for a story in no collection", async () => {
			const entries = await listCatalogWithCollections(db, "en", { now: NOW });
			const bySlug = new Map(entries.map((entry) => [entry.i18n.slug, entry]));
			expect(bySlug.get("q-edge")?.collections).toEqual([]);
			expect(bySlug.get("q-medium")?.collections).toEqual([]);
		});

		it("applies the same visibility rules as listCatalog", async () => {
			const withCollections = await listCatalogWithCollections(db, "en", { now: NOW });
			const catalog = await listCatalog(db, "en", { now: NOW });
			expect(withCollections.map((entry) => entry.i18n.slug)).toEqual(
				catalog.map((entry) => entry.i18n.slug),
			);
			// beta/draft versions and the de-restricted row stay out.
			const slugs = new Set(withCollections.map((entry) => entry.i18n.slug));
			expect(slugs.has("q-beta")).toBe(false);
			expect(slugs.has("q-draft")).toBe(false);
		});

		it("does not leak memberships of other languages into the aggregation", async () => {
			// q-restricted's grimm membership must surface only in languages the
			// collection carries display data for; the de version is restricted,
			// so the de listing is empty altogether.
			const de = await listCatalogWithCollections(db, "de", { now: NOW });
			expect(de).toEqual([]);
		});

		it("forwards the filters to the underlying listing", async () => {
			const tales = await listCatalogWithCollections(db, "en", { type: "tale", now: NOW });
			expect(tales.map((entry) => entry.i18n.slug)).toEqual(["q-edge", "q-restricted", "q-tale"]);
			expect(tales.find((entry) => entry.i18n.slug === "q-tale")?.collections).toHaveLength(2);
		});
	});

	// -----------------------------------------------------------------------
	// add-seo-base 1.3 — published siblings and the indexable-page set
	// -----------------------------------------------------------------------

	describe("listStoryVersionLangs", () => {
		it("returns the published version cluster, self included", async () => {
			// Ordered by lang — SQLite binary collation puts "de" before "en".
			// With the de restriction expired, both versions are advertised.
			const versions = await listStoryVersionLangs(db, S.restricted, { now: FUTURE + 1 });
			expect(versions).toEqual([
				{ lang: "de", slug: "q-restricted-de" },
				{ lang: "en", slug: "q-restricted" },
			]);
		});

		it("omits a sibling restricted in its own market (its page 404s)", async () => {
			// harden-review-findings 3.1: getStoryBySlug hides q-restricted-de
			// until 2030, so hreflang/"Also in" must not point at it.
			const versions = await listStoryVersionLangs(db, S.restricted, { now: NOW });
			expect(versions).toEqual([{ lang: "en", slug: "q-restricted" }]);
		});

		it("omits beta and draft siblings", async () => {
			// Only the en version of q-beta exists and it is beta — no published
			// sibling at all, so the hreflang cluster of that page is empty.
			await expect(listStoryVersionLangs(db, S.beta)).resolves.toEqual([]);
			await expect(listStoryVersionLangs(db, S.draft)).resolves.toEqual([]);
		});

		it("returns one version for a single-language story", async () => {
			await expect(listStoryVersionLangs(db, S.tale)).resolves.toEqual([
				{ lang: "en", slug: "q-tale" },
			]);
		});
	});

	describe("listIndexablePages", () => {
		it("lists the published stories of the language with chapters and versions", async () => {
			const pages = await listIndexablePages(db, "en");
			const slugs = pages.stories.map((story) => story.slug);
			// Published-only, market-restriction-aware, ordered by title: beta,
			// draft and the de-restricted rows stay out of the en listing;
			// q-restricted IS restricted in de, not en.
			expect(slugs).toEqual(["q-book", "q-edge", "q-medium", "q-restricted", "q-tale"]);

			const book = pages.stories.find((story) => story.slug === "q-medium");
			expect(book?.type).toBe("book");
			expect(book?.chapterNumbers).toEqual([1, 2]);
			expect(book?.versions).toEqual([{ lang: "en", slug: "q-medium" }]);
			expect(book?.updatedAt).toBe(TS);

			// The de sibling is restricted in its market — not in the cluster.
			const restricted = pages.stories.find((story) => story.slug === "q-restricted");
			expect(restricted?.versions).toEqual([{ lang: "en", slug: "q-restricted" }]);
			// A tale has its single chapter but sitemap consumers emit episode
			// addresses for books only — the shape still carries the number.
			const tale = pages.stories.find((story) => story.slug === "q-tale");
			expect(tale?.chapterNumbers).toEqual([1]);
		});

		it("carries the published cover versions of the story and its episodes", async () => {
			await db
				.update(schema.storyI18n)
				.set({ coverVersion: 3, coverAlt: "A cover" })
				.where(and(eq(schema.storyI18n.storyId, S.medium), eq(schema.storyI18n.lang, "en")));
			await db
				.update(schema.chapterI18n)
				.set({ coverVersion: 6, coverAlt: "Episode cover" })
				.where(eq(schema.chapterI18n.id, CI.med2));
			try {
				const pages = await listIndexablePages(db, "en");
				const book = pages.stories.find((story) => story.slug === "q-medium");
				expect(book?.coverVersion).toBe(3);
				expect(book?.chapterCoverVersions).toEqual({ 2: 6 });
				const tale = pages.stories.find((story) => story.slug === "q-tale");
				expect(tale?.coverVersion).toBeNull();
				expect(tale?.chapterCoverVersions).toEqual({});
				// The detail queries return the same columns on the rows.
				const found = await mustGetStory("en", "q-medium");
				expect(found.i18n.coverVersion).toBe(3);
				expect(found.i18n.coverAlt).toBe("A cover");
				const episodes = await getStoryEpisodes(db, found.story, "en");
				expect(episodes.map((episode) => episode.i18n.coverVersion)).toEqual([null, 6]);
			} finally {
				await db
					.update(schema.storyI18n)
					.set({ coverVersion: null, coverAlt: null })
					.where(eq(schema.storyI18n.storyId, S.medium));
				await db
					.update(schema.chapterI18n)
					.set({ coverVersion: null, coverAlt: null })
					.where(eq(schema.chapterI18n.id, CI.med2));
			}
		});

		it("excludes a story restricted in the requested language", async () => {
			const pages = await listIndexablePages(db, "de");
			// The de restriction (until 2030) hides q-restricted; no other story
			// carries a de version.
			expect(pages.stories).toEqual([]);
		});

		it("lists the collection hubs of the language with their creation time", async () => {
			const pages = await listIndexablePages(db, "en");
			expect(pages.hubs).toEqual([
				{ slug: "q-grimm", createdAt: TS },
				{ slug: "q-oz", createdAt: TS },
			]);
		});

		it("omits a hub without a listed member in the language", async () => {
			// q-grimm-de's only de member (q-restricted-de) is restricted until
			// 2030 and q-tale has no de version: the de hub is empty.
			const pages = await listIndexablePages(db, "de", { now: NOW });
			expect(pages.stories).toEqual([]);
			expect(pages.hubs).toEqual([]);
		});

		it("lists the hub once a de member is servable", async () => {
			const pages = await listIndexablePages(db, "de", { now: FUTURE + 1 });
			expect(pages.stories.map((story) => story.slug)).toEqual(["q-restricted-de"]);
			expect(pages.hubs).toEqual([{ slug: "q-grimm-de", createdAt: TS }]);
		});
	});

	describe("hub and episode clusters (harden-review-findings 3.1/3.3/3.5)", () => {
		it("lists a hub's language versions only where it has a listed member", async () => {
			await expect(listCollectionVersionLangs(db, COL.grimm, { now: NOW })).resolves.toEqual([
				{ lang: "en", slug: "q-grimm" },
			]);
			await expect(listCollectionVersionLangs(db, COL.grimm, { now: FUTURE + 1 })).resolves.toEqual(
				[
					{ lang: "de", slug: "q-grimm-de" },
					{ lang: "en", slug: "q-grimm" },
				],
			);
		});

		it("returns a hub's listed member ids (same membership as the listing)", async () => {
			const ids = await listCollectionMemberIds(db, COL.grimm, "en", { now: NOW });
			const listed = await getCollectionStories(db, COL.grimm, "en", { now: NOW });
			expect([...ids].sort()).toEqual(listed.map((entry) => entry.story.id).sort());
			await expect(listCollectionMemberIds(db, COL.grimm, "de", { now: NOW })).resolves.toEqual([]);
		});

		it("lists chapter numbers per language", async () => {
			await expect(listStoryChapterLangs(db, S.medium)).resolves.toEqual([
				{ lang: "en", number: 1 },
				{ lang: "en", number: 2 },
			]);
		});
	});

	// -----------------------------------------------------------------------
	// add-podcast-feed task 1.2 — the feed episodes of a language
	// -----------------------------------------------------------------------

	describe("listFeedItems", () => {
		// A second servable tale for the ordering pin, inserted (and removed
		// again) like the COLX fixture above. Its master-row created_at is
		// LATER than the shared TS while its review happened EARLIER: ordering
		// by reviewed_at puts it after q-tale; ordering by created_at would
		// wrongly put it first (decision 3 pinned by the assertion below).
		const F = {
			story: "cq-feed-story",
			chapter: "cq-feed-chapter",
			i18n: "cq-feed-i18n",
			audio: "cq-feed-audio",
		};
		const F_REVIEWED_AT = TS - 24 * 60 * 60 * 1000;
		const F_CREATED_AT = TS + 24 * 60 * 60 * 1000;

		beforeAll(async () => {
			// Rerun safety for the extra tale this describe adds.
			await db.batch([
				db.delete(schema.audioAssets).where(inArray(schema.audioAssets.id, [F.audio])),
				db.delete(schema.chapterI18n).where(inArray(schema.chapterI18n.id, [F.i18n])),
				db.delete(schema.chapters).where(inArray(schema.chapters.id, [F.chapter])),
				db.delete(schema.stories).where(inArray(schema.stories.id, [F.story])),
			]);
			await db.batch([
				db.insert(schema.stories).values({
					id: F.story,
					type: "tale",
					originLang: "en",
					sourceCollection: "gutenberg",
					pdSourceRef: "x",
					pdNotes: "x",
					ageMin: 3,
					ageMax: 7,
					status: "published",
					createdAt: F_CREATED_AT,
					updatedAt: TS,
				}),
				db.insert(schema.chapters).values({ id: F.chapter, storyId: F.story, number: 1 }),
				db.insert(schema.chapterI18n).values({
					id: F.i18n,
					chapterId: F.chapter,
					lang: "en",
					title: "Feed Chapter",
					textMd: "Feed text.",
					estMinutes: 4,
					status: "published",
				}),
				db.insert(schema.storyI18n).values({
					storyId: F.story,
					lang: "en",
					slug: "q-feed-old",
					title: "Feed Old Tale",
					summary: "Feed Old Tale summary",
					aboutMd: "Feed Old Tale about",
					status: "published",
					reviewedBy: "reviewer",
					reviewedAt: F_REVIEWED_AT,
				}),
				db.insert(schema.audioAssets).values({
					id: F.audio,
					chapterI18nId: F.i18n,
					version: 1,
					status: "ready",
					r2Key: "en/q-feed/ch1-v1.mp3",
					bytes: 21,
					durationS: 60,
					contentType: "audio/mpeg",
				}),
			]);
		});

		afterAll(async () => {
			await db.batch([
				db.delete(schema.audioAssets).where(inArray(schema.audioAssets.id, [F.audio])),
				db.delete(schema.chapterI18n).where(inArray(schema.chapterI18n.id, [F.i18n])),
				db.delete(schema.chapters).where(inArray(schema.chapters.id, [F.chapter])),
				db.delete(schema.stories).where(inArray(schema.stories.id, [F.story])),
			]);
		});

		it("serves only published tales with a ready master, newest first", async () => {
			const items = await listFeedItems(db, "en");
			// Servable: q-tale (pubDate = created_at TS, reviewed_at null) and
			// q-feed-old (pubDate = reviewed_at). Excluded: the books q-book /
			// q-medium (type), q-beta (beta version), q-draft (draft master),
			// q-restricted and q-edge (published tales WITHOUT a ready master).
			expect(items.map((item) => item.slug)).toEqual(["q-tale", "q-feed-old"]);
			expect(items.map((item) => item.pubDate)).toEqual([TS, F_REVIEWED_AT]);
		});

		it("prefers reviewed_at over created_at for the release date", async () => {
			// If created_at ever won, q-feed-old (created AFTER TS) would sort
			// ahead of q-tale and carry the wrong pubDate.
			const items = await listFeedItems(db, "en");
			expect(items.map((item) => item.slug)).not.toEqual(["q-feed-old", "q-tale"]);
		});

		it("attaches the latest ready audio version of each tale", async () => {
			const [tale] = await listFeedItems(db, "en").then((items) =>
				items.filter((item) => item.slug === "q-tale"),
			);
			// v1 and v2 are ready, v3 is generating: v2 must win (bytes 11).
			expect(tale?.bytes).toBe(11);
			expect(tale?.r2Key).toBe("en/q-tale/tale-v2.mp3");
			expect(tale?.durationSeconds).toBe(328);
		});

		it("excludes market-restricted versions", async () => {
			// The de restriction (until 2030) hides the only de tale.
			await expect(listFeedItems(db, "de")).resolves.toEqual([]);
		});
	});

	// -----------------------------------------------------------------------
	// harden-review-findings 3.2 — D1's 100-bound-parameter ceiling
	// -----------------------------------------------------------------------

	describe("catalogs beyond 100 stories", () => {
		// An isolated language so the earlier describes keep their fixture.
		const LANG = "fr";
		const COUNT = 120;
		const ids = Array.from({ length: COUNT }, (_, i) => `cq-bulk-${String(i).padStart(3, "0")}`);
		const BULK_COL = "cq-col-bulk";
		type BatchStatement = Parameters<typeof db.batch>[0][number];

		async function cleanup() {
			const chapterIds = ids.map((id) => `${id}-ch`);
			const statements: BatchStatement[] = [
				db
					.delete(schema.storyCollections)
					.where(eq(schema.storyCollections.collectionId, BULK_COL)),
				db.delete(schema.collectionI18n).where(eq(schema.collectionI18n.collectionId, BULK_COL)),
				db.delete(schema.collections).where(eq(schema.collections.id, BULK_COL)),
			];
			// Deletes chunked well below the ceiling themselves.
			for (let i = 0; i < COUNT; i += 50) {
				const slice = ids.slice(i, i + 50);
				const chSlice = chapterIds.slice(i, i + 50);
				statements.push(
					db.delete(schema.audioAssets).where(inArray(schema.audioAssets.chapterI18nId, chSlice)),
					db.delete(schema.chapterI18n).where(inArray(schema.chapterI18n.id, chSlice)),
					db.delete(schema.chapters).where(inArray(schema.chapters.id, chSlice)),
					db.delete(schema.storyI18n).where(inArray(schema.storyI18n.storyId, slice)),
					db.delete(schema.stories).where(inArray(schema.stories.id, slice)),
				);
			}
			const [first, ...rest] = statements;
			if (first) {
				await db.batch([first, ...rest]);
			}
		}

		beforeAll(async () => {
			await cleanup();
			const statements: BatchStatement[] = [
				db.insert(schema.collections).values({ id: BULK_COL, createdAt: TS }),
				db
					.insert(schema.collectionI18n)
					.values({ collectionId: BULK_COL, lang: LANG, slug: "q-bulk", name: "Bulk" }),
			];
			// One row per statement: a multi-row insert would itself exceed the
			// parameter ceiling.
			for (const id of ids) {
				statements.push(
					db.insert(schema.stories).values({
						id,
						type: "tale",
						originLang: "en",
						sourceCollection: "gutenberg",
						pdSourceRef: "x",
						pdNotes: "x",
						ageMin: 3,
						ageMax: 7,
						status: "published",
						createdAt: TS,
						updatedAt: TS,
					}),
					db.insert(schema.storyI18n).values({
						storyId: id,
						lang: LANG,
						slug: id,
						title: id,
						summary: "s",
						aboutMd: "a",
						status: "published",
					}),
					db.insert(schema.chapters).values({ id: `${id}-ch`, storyId: id, number: 1 }),
					db.insert(schema.chapterI18n).values({
						id: `${id}-ch`,
						chapterId: `${id}-ch`,
						lang: LANG,
						title: "c",
						textMd: "t",
						estMinutes: 4,
						status: "published",
					}),
					db.insert(schema.audioAssets).values({
						id: `${id}-a`,
						chapterI18nId: `${id}-ch`,
						version: 1,
						status: "ready",
						r2Key: `${LANG}/${id}/a.mp3`,
						bytes: 1,
						durationS: 60,
						contentType: "audio/mpeg",
					}),
					db.insert(schema.storyCollections).values({ storyId: id, collectionId: BULK_COL }),
				);
			}
			const [first, ...rest] = statements;
			if (first) {
				await db.batch([first, ...rest]);
			}
		});

		afterAll(cleanup);

		it("builds the sitemap set for more than 100 stories", async () => {
			const pages = await listIndexablePages(db, LANG, { now: NOW });
			expect(pages.stories).toHaveLength(COUNT);
			expect(pages.stories.every((story) => story.chapterNumbers.length === 1)).toBe(true);
			expect(pages.stories.every((story) => story.versions.length === 1)).toBe(true);
			expect(pages.hubs).toEqual([{ slug: "q-bulk", createdAt: TS }]);
		});

		it("builds the podcast feed for more than 100 tales", async () => {
			await expect(listFeedItems(db, LANG, { now: NOW })).resolves.toHaveLength(COUNT);
		});

		it("aggregates collections for more than 100 catalog entries", async () => {
			const entries = await listCatalogWithCollections(db, LANG, { now: NOW });
			expect(entries).toHaveLength(COUNT);
			expect(entries.every((entry) => entry.collections.length === 1)).toBe(true);
		});
	});
});
