/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "../../src/db/schema";
import { handleStream, type StreamDeps } from "../../src/lib/stream";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (see tests/workers/migrations.test.ts).
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;

// Every test file gets isolated storage, so applying the migrations here is
// safe (same recipe as migrations.test.ts).
const db = drizzle(env.DB, { schema });

// Fixed ids/keys so the pre-insert cleanup makes reruns idempotent. Keys are
// schema-valid `audio_assets.r2_key` values (`<lang>/<story-slug>/<file>`,
// src/lib/audio/r2-key.ts) — the stream handler validates them before
// redirecting, so fixture keys must pass the shared schema.
const TALE = {
	storyId: "stream-test-tale",
	chapterId: "stream-test-tale-ch",
	chapterI18nId: "stream-test-tale-ci",
	assetReady: "stream-test-asset-tale",
	assetWip: "stream-test-asset-tale-wip",
	key: "en/stream-test/tale.mp3",
	bytes: 1000,
};
const BOOK = {
	storyId: "stream-test-book",
	ch1Id: "stream-test-book-ch1",
	ch2Id: "stream-test-book-ch2",
	ch1I18nId: "stream-test-book-ci1",
	ch2I18nId: "stream-test-book-ci2",
	assetCh1: "stream-test-asset-book-ch1",
	assetCh2: "stream-test-asset-book-ch2",
	ch1Key: "en/stream-test/book-ch1.mp3",
	ch2Key: "en/stream-test/book-ch2.mp3",
	ch1Bytes: 2000,
	ch2Bytes: 3000,
};
const BAD_KEY = {
	// Its own chapter i18n row (the ready asset owns TALE's), attached to the
	// free tale story so the request reaches the redirect branch.
	chapterI18nId: "stream-test-tale-ci-bad",
	assetId: "stream-test-asset-tale-bad",
	// Traversal + non-slug segments: rejected by the shared r2-key schema.
	key: "../evil/key.mp3",
};
// Publication fixtures (harden-review-findings 1.3): paid chapter-2 assets of
// BOOK in a beta (fr) and a draft (nl) language version, and of a draft story.
const PUB = {
	frI18nId: "stream-test-book-ci2-fr",
	nlI18nId: "stream-test-book-ci2-nl",
	assetFrBeta: "stream-test-asset-book-ch2-fr",
	assetNlDraft: "stream-test-asset-book-ch2-nl",
	frKey: "fr/stream-test/book-ch2.mp3",
	nlKey: "nl/stream-test/book-ch2.mp3",
	draftStoryId: "stream-test-draft",
	draftChId: "stream-test-draft-ch2",
	draftI18nId: "stream-test-draft-ci2",
	assetDraftStory: "stream-test-asset-draft-ch2",
	draftKey: "en/stream-test-draft/ch2.mp3",
	bytes: 500,
};
const ALL_ASSET_IDS = [
	PUB.assetFrBeta,
	PUB.assetNlDraft,
	PUB.assetDraftStory,
	TALE.assetReady,
	TALE.assetWip,
	BOOK.assetCh1,
	BOOK.assetCh2,
	BAD_KEY.assetId,
];
const ALL_CHAPTER_I18N_IDS = [
	PUB.frI18nId,
	PUB.nlI18nId,
	PUB.draftI18nId,
	TALE.chapterI18nId,
	BAD_KEY.chapterI18nId,
	BOOK.ch1I18nId,
	BOOK.ch2I18nId,
];
const ALL_CHAPTER_IDS = [TALE.chapterId, BOOK.ch1Id, BOOK.ch2Id, PUB.draftChId];
const ALL_STORY_IDS = [TALE.storyId, BOOK.storyId, PUB.draftStoryId];
const PRIVATE_KEYS = [TALE.key, BOOK.ch1Key, BOOK.ch2Key, PUB.frKey, PUB.nlKey, PUB.draftKey];
const PUBLIC_KEYS = [TALE.key];

// With a trailing slash, to prove the handler strips it when building the
// 302 Location.
const PUBLIC_BASE = "https://public.example.com/audio/";
const USER_ID = "stream-test-user";
const FIXED_NOW = 1_700_000_000_000;

/** Byte i of every fixture object is i % 256, so partial bodies are verifiable. */
function patternBytes(size: number): Uint8Array {
	const bytes = new Uint8Array(size);
	for (let i = 0; i < size; i++) {
		bytes[i] = i % 256;
	}
	return bytes;
}

function makeDeps(overrides: Partial<StreamDeps> = {}): StreamDeps {
	return {
		db,
		getSession: () => Promise.resolve(null),
		getSubscriptions: () => Promise.resolve([]),
		privateBucket: env.PRIVATE_BUCKET,
		publicBucket: env.PUBLIC_BUCKET,
		publicAudioBaseUrl: PUBLIC_BASE,
		now: FIXED_NOW,
		...overrides,
	};
}

/** Deps for a signed-in subscriber whose active period clearly covers FIXED_NOW. */
function makeEntitledDeps(overrides: Partial<StreamDeps> = {}): StreamDeps {
	return makeDeps({
		getSession: () => Promise.resolve({ userId: USER_ID }),
		getSubscriptions: () =>
			Promise.resolve([{ status: "active", currentPeriodEnd: FIXED_NOW + 3_600_000 }]),
		...overrides,
	});
}

function streamRequest(assetId: string, range?: string): Request {
	return new Request(`https://fabaluna.test/api/stream/${assetId}`, {
		method: "GET",
		headers: range === undefined ? {} : { range },
	});
}

describe("handleStream (Workers runtime, task 9.3)", () => {
	beforeAll(async () => {
		await applyD1Migrations(env.DB, migrations);

		// Clean up rows from earlier runs, then reseed (no foreign keys, but
		// keep child-first order for readability).
		await db.delete(schema.audioAssets).where(inArray(schema.audioAssets.id, ALL_ASSET_IDS));
		await db.delete(schema.chapterI18n).where(inArray(schema.chapterI18n.id, ALL_CHAPTER_I18N_IDS));
		await db.delete(schema.chapters).where(inArray(schema.chapters.id, ALL_CHAPTER_IDS));
		await db.delete(schema.stories).where(inArray(schema.stories.id, ALL_STORY_IDS));
		await db.delete(schema.storyI18n).where(inArray(schema.storyI18n.storyId, ALL_STORY_IDS));

		const now = FIXED_NOW;
		await db.batch([
			db.insert(schema.stories).values([
				{
					id: TALE.storyId,
					type: "tale",
					originLang: "en",
					sourceCollection: "gutenberg",
					pdSourceRef: "https://www.gutenberg.org/ebooks/16",
					pdNotes: "Stream handler fixture",
					ageMin: 4,
					ageMax: 8,
					freeChapters: 1,
					status: "published",
					createdAt: now,
					updatedAt: now,
				},
				{
					id: BOOK.storyId,
					type: "book",
					originLang: "en",
					sourceCollection: "gutenberg",
					pdSourceRef: "https://www.gutenberg.org/ebooks/12",
					pdNotes: "Stream handler fixture",
					ageMin: 6,
					ageMax: 10,
					freeChapters: 1,
					status: "published",
					createdAt: now,
					updatedAt: now,
				},
			]),
			db.insert(schema.chapters).values([
				{ id: TALE.chapterId, storyId: TALE.storyId, number: 1 },
				{ id: BOOK.ch1Id, storyId: BOOK.storyId, number: 1 },
				{ id: BOOK.ch2Id, storyId: BOOK.storyId, number: 2 },
			]),
			db.insert(schema.chapterI18n).values([
				{
					id: TALE.chapterI18nId,
					chapterId: TALE.chapterId,
					lang: "en",
					title: "Tale chapter",
					textMd: "Once upon a time.",
					status: "reviewed",
				},
				{
					id: BAD_KEY.chapterI18nId,
					chapterId: TALE.chapterId,
					lang: "de",
					title: "Märchenkapitel",
					textMd: "Es war einmal.",
					status: "reviewed",
				},
				{
					id: BOOK.ch1I18nId,
					chapterId: BOOK.ch1Id,
					lang: "en",
					title: "Book chapter 1",
					textMd: "First chapter.",
					status: "reviewed",
				},
				{
					id: BOOK.ch2I18nId,
					chapterId: BOOK.ch2Id,
					lang: "en",
					title: "Book chapter 2",
					textMd: "Second chapter.",
					status: "reviewed",
				},
			]),
			db.insert(schema.audioAssets).values([
				{
					id: TALE.assetReady,
					chapterI18nId: TALE.chapterI18nId,
					version: 1,
					status: "ready",
					r2Key: TALE.key,
					bytes: TALE.bytes,
					durationS: 60,
					contentType: "audio/mpeg",
				},
				{
					// Same chapter, regeneration in flight: must answer 404.
					id: TALE.assetWip,
					chapterI18nId: TALE.chapterI18nId,
					version: 2,
					status: "generating",
					r2Key: "en/stream-test/tale-wip.mp3",
					bytes: 555,
					durationS: 60,
					contentType: "audio/mpeg",
				},
				{
					// Corrupt key on an otherwise-ready free asset: the redirect
					// branch must refuse it with 500 (task 1.3).
					id: BAD_KEY.assetId,
					chapterI18nId: BAD_KEY.chapterI18nId,
					version: 1,
					status: "ready",
					r2Key: BAD_KEY.key,
					bytes: 42,
					durationS: 60,
					contentType: "audio/mpeg",
				},
				{
					id: BOOK.assetCh1,
					chapterI18nId: BOOK.ch1I18nId,
					version: 1,
					status: "ready",
					r2Key: BOOK.ch1Key,
					bytes: BOOK.ch1Bytes,
					durationS: 120,
					contentType: "audio/mpeg",
				},
				{
					id: BOOK.assetCh2,
					chapterI18nId: BOOK.ch2I18nId,
					version: 1,
					status: "ready",
					r2Key: BOOK.ch2Key,
					bytes: BOOK.ch2Bytes,
					durationS: 180,
					contentType: "audio/mpeg",
				},
			]),
		]);

		const version = (storyId: string, lang: string, slug: string, status: string) => ({
			storyId,
			lang,
			slug,
			title: slug,
			summary: "Fixture",
			aboutMd: "Fixture",
			status,
		});
		const asset = (id: string, chapterI18nId: string, r2Key: string) => ({
			id,
			chapterI18nId,
			version: 1,
			status: "ready",
			r2Key,
			bytes: PUB.bytes,
			durationS: 60,
			contentType: "audio/mpeg",
		});
		const chapterText = (id: string, chapterId: string, lang: string) => ({
			id,
			chapterId,
			lang,
			title: "Chapter 2",
			textMd: "Text.",
			status: "reviewed",
		});
		await db.batch([
			db.insert(schema.stories).values({
				id: PUB.draftStoryId,
				type: "book",
				originLang: "en",
				sourceCollection: "gutenberg",
				pdSourceRef: "https://www.gutenberg.org/ebooks/12",
				pdNotes: "Stream handler fixture",
				ageMin: 6,
				ageMax: 10,
				freeChapters: 1,
				status: "draft",
				createdAt: now,
				updatedAt: now,
			}),
			db
				.insert(schema.chapters)
				.values({ id: PUB.draftChId, storyId: PUB.draftStoryId, number: 2 }),
			db
				.insert(schema.storyI18n)
				.values([
					version(TALE.storyId, "en", "stream-test-tale", "published"),
					version(TALE.storyId, "de", "stream-test-tale", "published"),
					version(BOOK.storyId, "en", "stream-test-book", "published"),
					version(BOOK.storyId, "fr", "stream-test-book", "beta"),
					version(BOOK.storyId, "nl", "stream-test-book", "draft"),
					version(PUB.draftStoryId, "en", "stream-test-draft", "published"),
				]),
			db
				.insert(schema.chapterI18n)
				.values([
					chapterText(PUB.frI18nId, BOOK.ch2Id, "fr"),
					chapterText(PUB.nlI18nId, BOOK.ch2Id, "nl"),
					chapterText(PUB.draftI18nId, PUB.draftChId, "en"),
				]),
			db
				.insert(schema.audioAssets)
				.values([
					asset(PUB.assetFrBeta, PUB.frI18nId, PUB.frKey),
					asset(PUB.assetNlDraft, PUB.nlI18nId, PUB.nlKey),
					asset(PUB.assetDraftStory, PUB.draftI18nId, PUB.draftKey),
				]),
		]);

		// Clean up objects from earlier runs, then put small real files with
		// recognizable contents into the emulated buckets.
		await Promise.all([
			...PRIVATE_KEYS.map((key) => env.PRIVATE_BUCKET.delete(key)),
			...PUBLIC_KEYS.map((key) => env.PUBLIC_BUCKET.delete(key)),
		]);
		await Promise.all([
			env.PRIVATE_BUCKET.put(TALE.key, patternBytes(TALE.bytes)),
			env.PRIVATE_BUCKET.put(BOOK.ch1Key, patternBytes(BOOK.ch1Bytes)),
			env.PRIVATE_BUCKET.put(BOOK.ch2Key, patternBytes(BOOK.ch2Bytes)),
			env.PUBLIC_BUCKET.put(TALE.key, patternBytes(TALE.bytes)),
			...[PUB.frKey, PUB.nlKey, PUB.draftKey].map((key) =>
				env.PRIVATE_BUCKET.put(key, patternBytes(PUB.bytes)),
			),
		]);
	});

	it("answers 404 with JSON for an unknown asset id", async () => {
		const response = await handleStream(
			streamRequest("stream-test-missing"),
			"stream-test-missing",
			makeEntitledDeps(),
		);
		expect(response.status).toBe(404);
		await expect(response.json()).resolves.toEqual({ error: "not found" });
	});

	it("answers 404 for a not-ready asset, even with an entitled session", async () => {
		const response = await handleStream(
			streamRequest(TALE.assetWip),
			TALE.assetWip,
			makeEntitledDeps(),
		);
		expect(response.status).toBe(404);
		await expect(response.json()).resolves.toEqual({ error: "not found" });
	});

	it("redirects a free chapter to the public URL before auth, even signed out", async () => {
		// deps(): getSession returns null — free precedes 401 per decision 11.
		const response = await handleStream(
			streamRequest(TALE.assetReady),
			TALE.assetReady,
			makeDeps(),
		);
		expect(response.status).toBe(302);
		expect(response.headers.get("location")).toBe(`https://public.example.com/audio/${TALE.key}`);
		expect(await response.text()).toBe("");

		// Chapter 1 of a free_chapters=1 book is free by the same rule, for a
		// signed-in subscriber too: the decision is by rule, never by bucket.
		const bookCh1 = await handleStream(
			streamRequest(BOOK.assetCh1),
			BOOK.assetCh1,
			makeEntitledDeps(),
		);
		expect(bookCh1.status).toBe(302);
		expect(bookCh1.headers.get("location")).toBe(`https://public.example.com/audio/${BOOK.ch1Key}`);
	});

	it("answers 500 and never redirects when a free asset's r2_key is malformed", async () => {
		// A corrupt key must not become the 302's Location (task 1.3): the
		// redirect branch validates through the shared r2-key schema first.
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const response = await handleStream(
				streamRequest(BAD_KEY.assetId),
				BAD_KEY.assetId,
				makeDeps(), // signed out — free precedes auth, so the branch is reached
			);
			expect(response.status).toBe(500);
			await expect(response.json()).resolves.toEqual({ error: "internal error" });
			expect(response.headers.get("location")).toBeNull();
			expect(errorSpy).toHaveBeenCalledTimes(1);
			expect(String(errorSpy.mock.calls[0]?.[0])).toContain(BAD_KEY.assetId);
		} finally {
			errorSpy.mockRestore();
		}
	});

	it("answers 401 for a paid chapter when signed out", async () => {
		const response = await handleStream(
			streamRequest(BOOK.assetCh2),
			BOOK.assetCh2,
			makeDeps(), // no session
		);
		expect(response.status).toBe(401);
		await expect(response.json()).resolves.toEqual({ error: "sign in required" });
	});

	it("answers 403 for a signed-in user without a subscription", async () => {
		const response = await handleStream(
			streamRequest(BOOK.assetCh2),
			BOOK.assetCh2,
			makeEntitledDeps({ getSubscriptions: () => Promise.resolve([]) }),
		);
		expect(response.status).toBe(403);
		await expect(response.json()).resolves.toEqual({ error: "not entitled" });
	});

	it("answers 429 with Retry-After once the per-user limiter refuses, keyed by user id", async () => {
		const keys: string[] = [];
		const limiter = {
			limit: ({ key }: { key: string }) => {
				keys.push(key);
				return Promise.resolve({ success: false });
			},
		};
		const getSubscriptions = vi.fn(() => Promise.resolve([]));
		const response = await handleStream(
			streamRequest(BOOK.assetCh2),
			BOOK.assetCh2,
			makeEntitledDeps({ limiter, getSubscriptions }),
		);
		expect(response.status).toBe(429);
		expect(response.headers.get("Retry-After")).toBe("60");
		await expect(response.json()).resolves.toEqual({ error: "too many requests" });
		expect(keys).toEqual([USER_ID]);
		// Stopped before any entitlement lookup or R2 read.
		expect(getSubscriptions).not.toHaveBeenCalled();
	});

	it("streams normally while the per-user limiter allows, and never limits free chapters", async () => {
		const limiter = { limit: vi.fn(() => Promise.resolve({ success: true })) };
		const paid = await handleStream(
			streamRequest(BOOK.assetCh2),
			BOOK.assetCh2,
			makeEntitledDeps({ limiter }),
		);
		expect(paid.status).toBe(200);
		expect(limiter.limit).toHaveBeenCalledTimes(1);
		const free = await handleStream(
			streamRequest(BOOK.assetCh1),
			BOOK.assetCh1,
			makeDeps({ limiter }),
		);
		expect(free.status).toBe(302);
		expect(limiter.limit).toHaveBeenCalledTimes(1);
	});

	it("answers 403 for a signed-in user with a canceled subscription", async () => {
		const response = await handleStream(
			streamRequest(BOOK.assetCh2),
			BOOK.assetCh2,
			makeEntitledDeps({
				getSubscriptions: () =>
					Promise.resolve([{ status: "canceled", currentPeriodEnd: FIXED_NOW + 3_600_000 }]),
			}),
		);
		expect(response.status).toBe(403);
		await expect(response.json()).resolves.toEqual({ error: "not entitled" });
	});

	it("grants access when any of the user's subscriptions is entitled", async () => {
		// An old canceled subscription heard from most recently must not mask
		// a newer active one.
		const response = await handleStream(
			streamRequest(BOOK.assetCh2),
			BOOK.assetCh2,
			makeEntitledDeps({
				getSubscriptions: () =>
					Promise.resolve([
						{ status: "canceled", currentPeriodEnd: FIXED_NOW - 3_600_000 },
						{ status: "active", currentPeriodEnd: FIXED_NOW + 3_600_000 },
					]),
			}),
		);
		expect(response.status).toBe(200);
	});

	it("streams a beta language version to an entitled user", async () => {
		const response = await handleStream(
			streamRequest(PUB.assetFrBeta),
			PUB.assetFrBeta,
			makeEntitledDeps(),
		);
		expect(response.status).toBe(200);
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(patternBytes(PUB.bytes));
	});

	it("answers 404 for audio of a draft version or a draft story, even when entitled", async () => {
		for (const id of [PUB.assetNlDraft, PUB.assetDraftStory]) {
			const response = await handleStream(streamRequest(id), id, makeEntitledDeps());
			expect(response.status).toBe(404);
			await expect(response.json()).resolves.toEqual({ error: "not found" });
		}
	});

	it("serves the full file at 200 when no Range header is present", async () => {
		// Book chapter 2 is paid (chapter 1 of this book is the free one).
		const response = await handleStream(
			streamRequest(BOOK.assetCh2),
			BOOK.assetCh2,
			makeEntitledDeps(),
		);
		expect(response.status).toBe(200);
		expect(response.headers.get("content-length")).toBe(String(BOOK.ch2Bytes));
		expect(response.headers.get("content-type")).toBe("audio/mpeg");
		expect(response.headers.get("accept-ranges")).toBe("bytes");
		expect(response.headers.get("etag")).toBe(`"${BOOK.assetCh2}-v1"`);
		expect(response.headers.get("cache-control")).toBe("private, max-age=3600");
		const body = new Uint8Array(await response.arrayBuffer());
		expect(body).toEqual(patternBytes(BOOK.ch2Bytes));
	});

	it("serves 206 with correct Content-Range, length and body for a start-end range", async () => {
		const response = await handleStream(
			streamRequest(BOOK.assetCh2, "bytes=100-199"),
			BOOK.assetCh2,
			makeEntitledDeps(),
		);
		expect(response.status).toBe(206);
		expect(response.headers.get("content-range")).toBe(`bytes 100-199/${BOOK.ch2Bytes}`);
		expect(response.headers.get("content-length")).toBe("100");
		const body = new Uint8Array(await response.arrayBuffer());
		expect(body).toEqual(patternBytes(BOOK.ch2Bytes).slice(100, 200));
	});

	it("serves 206 with the last bytes for a suffix range", async () => {
		const response = await handleStream(
			streamRequest(BOOK.assetCh2, "bytes=-100"),
			BOOK.assetCh2,
			makeEntitledDeps(),
		);
		expect(response.status).toBe(206);
		expect(response.headers.get("content-range")).toBe(`bytes 2900-2999/${BOOK.ch2Bytes}`);
		expect(response.headers.get("content-length")).toBe("100");
		const body = new Uint8Array(await response.arrayBuffer());
		expect(body).toEqual(patternBytes(BOOK.ch2Bytes).slice(2900, 3000));
	});

	it("answers 416 with bytes */size when the range starts beyond the file", async () => {
		const response = await handleStream(
			streamRequest(BOOK.assetCh2, "bytes=3000-"),
			BOOK.assetCh2,
			makeEntitledDeps(),
		);
		expect(response.status).toBe(416);
		expect(response.headers.get("content-range")).toBe(`bytes */${BOOK.ch2Bytes}`);
	});

	it("answers a multi-range request with the whole file at 200", async () => {
		const response = await handleStream(
			streamRequest(BOOK.assetCh2, "bytes=0-99,200-299"),
			BOOK.assetCh2,
			makeEntitledDeps(),
		);
		expect(response.status).toBe(200);
		expect(response.headers.get("content-length")).toBe(String(BOOK.ch2Bytes));
		const body = new Uint8Array(await response.arrayBuffer());
		expect(body).toEqual(patternBytes(BOOK.ch2Bytes));
	});

	it("answers an unparseable Range header with the whole file at 200", async () => {
		const response = await handleStream(
			streamRequest(BOOK.assetCh2, "bytes=abc"),
			BOOK.assetCh2,
			makeEntitledDeps(),
		);
		expect(response.status).toBe(200);
		expect(response.headers.get("content-length")).toBe(String(BOOK.ch2Bytes));
		const body = new Uint8Array(await response.arrayBuffer());
		expect(body).toEqual(patternBytes(BOOK.ch2Bytes));
	});

	it("answers HEAD with GET's status and headers and an empty body", async () => {
		const plain = await handleStream(
			new Request(`https://fabaluna.test/api/stream/${BOOK.assetCh2}`, { method: "HEAD" }),
			BOOK.assetCh2,
			makeEntitledDeps(),
		);
		expect(plain.status).toBe(200);
		expect(plain.body).toBeNull();
		expect(plain.headers.get("content-length")).toBe(String(BOOK.ch2Bytes));
		expect(plain.headers.get("content-type")).toBe("audio/mpeg");
		expect(plain.headers.get("accept-ranges")).toBe("bytes");
		expect(plain.headers.get("etag")).toBe(`"${BOOK.assetCh2}-v1"`);
		expect(plain.headers.get("cache-control")).toBe("private, max-age=3600");

		const ranged = await handleStream(
			new Request(`https://fabaluna.test/api/stream/${BOOK.assetCh2}`, {
				method: "HEAD",
				headers: { range: "bytes=100-199" },
			}),
			BOOK.assetCh2,
			makeEntitledDeps(),
		);
		expect(ranged.status).toBe(206);
		expect(ranged.body).toBeNull();
		expect(ranged.headers.get("content-range")).toBe(`bytes 100-199/${BOOK.ch2Bytes}`);
		expect(ranged.headers.get("content-length")).toBe("100");
	});

	it("a market restriction recorded after publication stops the stream (404); others are unaffected", async () => {
		const restrict = (lang: string, restrictedUntil: number) =>
			db.insert(schema.storyRestrictions).values({ storyId: BOOK.storyId, lang, restrictedUntil });
		const clear = () =>
			db.delete(schema.storyRestrictions).where(eq(schema.storyRestrictions.storyId, BOOK.storyId));
		try {
			// Unrestricted: the paid chapter streams.
			const open = await handleStream(
				streamRequest(BOOK.assetCh2),
				BOOK.assetCh2,
				makeEntitledDeps(),
			);
			expect(open.status).toBe(200);
			await open.arrayBuffer();

			// A restriction in ANOTHER market does not touch the English audio.
			await restrict("de", FIXED_NOW + 3_600_000);
			const other = await handleStream(
				streamRequest(BOOK.assetCh2),
				BOOK.assetCh2,
				makeEntitledDeps(),
			);
			expect(other.status).toBe(200);
			await other.arrayBuffer();
			await clear();

			// An EXPIRED restriction no longer blocks.
			await restrict("en", FIXED_NOW - 1);
			const expired = await handleStream(
				streamRequest(BOOK.assetCh2),
				BOOK.assetCh2,
				makeEntitledDeps(),
			);
			expect(expired.status).toBe(200);
			await expired.arrayBuffer();
			await clear();

			// An active restriction in the chapter's language: paid AND free
			// chapters both answer 404 (the lookup runs before either branch).
			await restrict("en", FIXED_NOW + 3_600_000);
			const paid = await handleStream(
				streamRequest(BOOK.assetCh2),
				BOOK.assetCh2,
				makeEntitledDeps(),
			);
			expect(paid.status).toBe(404);
			expect(await paid.json()).toEqual({ error: "not found" });
			const free = await handleStream(streamRequest(BOOK.assetCh1), BOOK.assetCh1, makeDeps());
			expect(free.status).toBe(404);
		} finally {
			await clear();
		}
	});
});
