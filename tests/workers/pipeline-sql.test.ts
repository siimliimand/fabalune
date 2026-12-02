/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { type PipelineConfig, pipelineFileSchema } from "../../pipeline/config";
import type { ObjectStore, D1Database as PipelineD1, PipelineIo } from "../../pipeline/context";
import type { D1Statement } from "../../pipeline/io/d1-rest";
import { type Manifest, readManifest, upsertItem, writeManifest } from "../../pipeline/io/manifest";
import type { StateStore } from "../../pipeline/io/store";
import { loadFacts as loadBookendFacts } from "../../pipeline/steps/bookends";
import { listCast, listVoices, setCastMember, setVoice } from "../../pipeline/steps/cast";
import { loadFacts as loadCoverFacts } from "../../pipeline/steps/cover";
import { applyLocalization } from "../../pipeline/steps/localize";
import { sha256Hex } from "../../pipeline/steps/master";
import { runPublish } from "../../pipeline/steps/publish";
import { runRenameSlug } from "../../pipeline/steps/rename-slug";
import { applyRetell } from "../../pipeline/steps/retell";
import { applyScript } from "../../pipeline/steps/script";
import { runSource } from "../../pipeline/steps/source";
import { runStatus } from "../../pipeline/steps/status";
import { bookendTextDigest, loadScript } from "../../pipeline/steps/voice";

// Pipeline SQL against the REAL migrations (fix-site-review-findings 2.1).
//
// The pipeline issues hand-written SQL through `io.d1` and its unit tests use
// in-memory fakes, so a migration that renames a column or adds a NOT NULL
// one would break publishing without any test failing. Here the real steps
// run over a D1 adapter on the migrated Miniflare database: every statement
// they issue must execute, and the rows must be what the pipeline expects.
//
// Seams replaced: the object stores and manifest state (memory), the
// network (global fetch: the PD source and the revalidate call), the native
// image encoder (sharp/resvg cannot load in workerd) and the ElevenLabs SDK.
// Nothing about the SQL is faked.

const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;

vi.mock("@elevenlabs/elevenlabs-js", () => ({
	ElevenLabsClient: class {},
	ElevenLabsEnvironment: {},
}));

vi.mock("../../pipeline/io/cover-render", () => ({
	// publish's cover placement only needs five byte arrays, one per size.
	encodeCoverSizes: async () => ({
		"512": new Uint8Array([5]),
		"768": new Uint8Array([7]),
		"1200": new Uint8Array([12]),
		"1400": new Uint8Array([14]),
		og: new Uint8Array([1]),
	}),
}));

// The approved bookends the master was built from: recorded on the manifest
// (the real readApprovedBookends reads exactly this).
const approved = {
	intro: "Hello, little one.",
	outro: "Goodnight.",
	digest: "approval-1",
	approvedBy: "Sim",
	approvedAt: "2026-12-02T00:00:00.000Z",
};

// ---------------------------------------------------------------------------
// The adapter: the pipeline's D1Database interface over the Worker's D1.
// ---------------------------------------------------------------------------

const executed: D1Statement[] = [];

function bindable(statement: D1Statement): D1PreparedStatement {
	const params = statement.params ?? [];
	for (const param of params) {
		// The D1 REST API rejects booleans and arrays (AGENTS.md gotcha), so a
		// statement carrying one would pass here but fail in production.
		if (typeof param === "boolean" || Array.isArray(param) || param === undefined) {
			throw new Error(`D1 REST would reject param ${String(param)} in: ${statement.sql}`);
		}
	}
	executed.push(statement);
	return env.DB.prepare(statement.sql).bind(...params);
}

const realD1: PipelineD1 = {
	rows: async <Row>(statement: D1Statement, rowSchema: z.ZodType<Row>) => {
		const { results } = await bindable(statement).all();
		return results.map((row) => rowSchema.parse(row));
	},
	execute: async (input) => {
		const list = Array.isArray(input) ? input : [input];
		// One D1 batch: atomic, like the REST endpoint's array body.
		const results = await env.DB.batch(list.map(bindable));
		return results.map((result) => ({
			results: result.results as Record<string, unknown>[],
			meta: {
				changes: result.meta.changes,
				duration: result.meta.duration,
				rows_read: result.meta.rows_read,
				rows_written: result.meta.rows_written,
			},
		}));
	},
};

function memoryState(): StateStore {
	const files = new Map<string, string>();
	return {
		read: async (key) => files.get(key) ?? null,
		write: async (key, contents) => {
			files.set(key, contents);
		},
		list: async (prefix) => [...files.keys()].filter((key) => key.startsWith(prefix)).sort(),
	};
}

function memoryObjects(): ObjectStore & { objects: Map<string, Uint8Array<ArrayBuffer>> } {
	const objects = new Map<string, Uint8Array<ArrayBuffer>>();
	return {
		objects,
		put: async (key, body) => {
			objects.set(key, typeof body === "string" ? new TextEncoder().encode(body) : body);
		},
		get: async (key) => {
			const body = objects.get(key);
			if (!body) {
				throw new Error(`missing ${key}`);
			}
			return body;
		},
		getText: async (key) => new TextDecoder().decode(objects.get(key)),
		head: async (key) => (objects.has(key) ? { bytes: 1, contentType: "image/webp" } : null),
		delete: async (key) => {
			objects.delete(key);
		},
		listKeys: async (prefix) => [...objects.keys()].filter((key) => key.startsWith(prefix)),
	};
}

function config(): PipelineConfig {
	const parsed = pipelineFileSchema.parse({
		CLOUDFLARE_ACCOUNT_ID: "a",
		CLOUDFLARE_API_TOKEN: "t",
		R2_ACCESS_KEY_ID: "k",
		R2_SECRET_ACCESS_KEY: "s",
		D1_DATABASE_ID_STAGING: "db-staging",
		D1_DATABASE_ID_PRODUCTION: "db-prod",
		R2_PUBLIC_BUCKET_STAGING: "pub-s",
		R2_PUBLIC_BUCKET_PRODUCTION: "pub-p",
		R2_PRIVATE_BUCKET_STAGING: "priv-s",
		R2_PRIVATE_BUCKET_PRODUCTION: "priv-p",
		ELEVENLABS_MODEL: "line-model",
		ELEVENLABS_DIALOGUE_MODEL: "dialogue-model",
	});
	return {
		...parsed,
		resolved: {
			env: "staging",
			d1DatabaseId: "db-staging",
			publicBucket: "pub-s",
			privateBucket: "priv-s",
			siteOrigin: "https://staging.example",
			revalidateToken: "token",
		},
	};
}

const privateStore = memoryObjects();
const publicStore = memoryObjects();
const io: PipelineIo = {
	config: config(),
	d1: realD1,
	privateStore,
	publicStore,
	state: memoryState(),
	elevenlabs: null,
	llm: null,
};

async function one<Row>(sql: string, ...params: Array<string | number | null>): Promise<Row> {
	const row = await env.DB.prepare(sql)
		.bind(...params)
		.first<Row>();
	if (row === null) {
		throw new Error(`no row for: ${sql}`);
	}
	return row;
}

async function count(table: string, where = "1 = 1", ...params: Array<string | number>) {
	const row = await one<{ n: number }>(
		`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`,
		...params,
	);
	return row.n;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SLUG = "rig-tale";
const DE_SLUG = "rig-maerchen";
const DE_SLUG_RENAMED = "rig-maerchen-neu";
const SOURCE_TEXT = "Once there was an old miller who owned a mill by the river.";
const RETOLD_TEXT =
	"Long ago a gentle miller lived beside a singing stream and ground the village corn.";
const FAR_FUTURE = Date.parse("2099-01-01T00:00:00Z");

const fetchCalls: Array<{ url: string; body: unknown }> = [];
beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: { body?: string }) => {
			if (url.endsWith("/api/admin/revalidate")) {
				const body = JSON.parse(init?.body ?? "{}");
				fetchCalls.push({ url, body });
				return new Response(JSON.stringify({ revalidated: true, ...body }), { status: 200 });
			}
			return new Response(SOURCE_TEXT, { status: 200 });
		}),
	);
});
afterAll(() => {
	vi.unstubAllGlobals();
});

async function manifestOf(lang = "en"): Promise<Manifest> {
	const manifest = await readManifest(io.state, SLUG, lang);
	if (!manifest) {
		throw new Error(`no manifest for ${lang}`);
	}
	return manifest;
}

// The steps depend on each other's rows (source → retell → cast → script →
// localize → publish → rename), exactly like a real run, so the tests run in
// order and share the database.
describe("pipeline SQL against the real migrations", () => {
	it("source: inserts the story, chapter, English draft and restriction; a re-run updates in place", async () => {
		const options = {
			slug: SLUG,
			url: "https://pd.test/rig.txt",
			collection: "Grimm",
			ref: "https://pd.test/rig",
			author: "Grimm",
			ageMin: 3,
			ageMax: 7,
			kind: "tale" as const,
			freeChapters: 1,
			chapters: 1,
			originLang: "en",
			notes: "fixture",
			restrictions: [{ lang: "fr", untilMs: FAR_FUTURE }],
		};
		const manifest = await runSource(io, options);
		const storyId = manifest.storyId;

		const story = await one<Record<string, unknown>>("SELECT * FROM stories WHERE id = ?", storyId);
		expect(story).toMatchObject({
			type: "tale",
			origin_lang: "en",
			source_collection: "Grimm",
			original_author: "Grimm",
			age_min: 3,
			age_max: 7,
			free_chapters: 1,
			status: "draft",
		});
		expect(await count("chapters", "story_id = ?", storyId)).toBe(1);
		expect(
			await one("SELECT slug, status FROM story_i18n WHERE story_id = ? AND lang = 'en'", storyId),
		).toEqual({ slug: SLUG, status: "draft" });
		expect(await count("chapter_i18n", "lang = 'en'")).toBe(1);
		expect(
			await one<{ restricted_until: number }>(
				"SELECT restricted_until FROM story_restrictions WHERE story_id = ? AND lang = 'fr'",
				storyId,
			),
		).toEqual({ restricted_until: FAR_FUTURE });

		// Re-run: the UPDATE path, a changed restriction, no duplicates, and a
		// published row's status is never touched by a refresh.
		await env.DB.prepare("UPDATE stories SET status = 'published' WHERE id = ?")
			.bind(storyId)
			.run();
		await runSource(io, {
			...options,
			ageMax: 8,
			restrictions: [{ lang: "fr", untilMs: FAR_FUTURE + 1 }],
		});
		expect(await one("SELECT age_max, status FROM stories WHERE id = ?", storyId)).toEqual({
			age_max: 8,
			status: "published",
		});
		await env.DB.prepare("UPDATE stories SET status = 'draft' WHERE id = ?").bind(storyId).run();
		expect(await count("stories")).toBe(1);
		expect(await count("chapters")).toBe(1);
		expect(
			(
				await one<{ restricted_until: number }>(
					"SELECT restricted_until FROM story_restrictions WHERE story_id = ?",
					storyId,
				)
			).restricted_until,
		).toBe(FAR_FUTURE + 1);
		// The fr restriction would block publishing fr only; drop it so the
		// publish fixtures below stay about en and de.
		await env.DB.prepare("DELETE FROM story_restrictions").run();
	});

	it("retell --apply: writes the language version and chapters, bumps text_version on change, records the editor", async () => {
		const manifest = await manifestOf();
		const draft = {
			story: {
				title: "The Singing Mill",
				summary: "A miller and his singing stream.",
				about_block: "About this tale. It is a gentle story about a miller.",
				seo_title: "The Singing Mill",
				seo_desc: "A gentle miller story.",
			},
			chapters: [{ number: 1, title: "The Mill", recap: null, text: RETOLD_TEXT }],
		};
		const first = await applyRetell(io, manifest, { draft, editedBy: "Sim" });
		expect(first.updatedChapters).toBe(1);
		expect(
			await one(
				"SELECT title, edited_by, status FROM story_i18n WHERE story_id = ? AND lang = 'en'",
				manifest.storyId,
			),
		).toEqual({ title: "The Singing Mill", edited_by: "Sim", status: "draft" });
		const chapter = await one<{ text_md: string; text_version: number; similarity_flag: number }>(
			"SELECT text_md, text_version, similarity_flag FROM chapter_i18n WHERE lang = 'en'",
		);
		// source seeded an empty placeholder (version 1), so the first apply is a change.
		expect(chapter).toMatchObject({ text_md: RETOLD_TEXT, text_version: 2, similarity_flag: 0 });

		// Changed text on a re-run bumps text_version (the UPDATE branch) and
		// clears any recorded sign-off.
		await env.DB.prepare(
			"UPDATE story_i18n SET reviewed_by = 'Old reviewer', reviewed_at = 1 WHERE story_id = ? AND lang = 'en'",
		)
			.bind(manifest.storyId)
			.run();
		const second = await applyRetell(io, await manifestOf(), {
			draft: { ...draft, chapters: [{ ...draft.chapters[0], text: `${RETOLD_TEXT} The end.` }] },
			editedBy: null,
		});
		expect(second.textVersionBumps).toEqual([1]);
		expect(await one("SELECT text_version FROM chapter_i18n WHERE lang = 'en'")).toEqual({
			text_version: 3,
		});
		expect(
			await one(
				"SELECT edited_by, reviewed_by, reviewed_at FROM story_i18n WHERE story_id = ? AND lang = 'en'",
				manifest.storyId,
			),
		).toEqual({ edited_by: "Sim", reviewed_by: null, reviewed_at: null });
	});

	it("cast: voices upsert, cast assignment upsert and read-backs", async () => {
		const narrator = await setVoice(io, {
			provider: "elevenlabs",
			providerVoiceId: "voice-narrator",
			lang: "en",
			displayName: "Narrator Voice",
			settingsJson: null,
		});
		const again = await setVoice(io, {
			provider: "elevenlabs",
			providerVoiceId: "voice-narrator",
			lang: "en",
			displayName: "Narrator Voice 2",
			settingsJson: '{"stability":0.5,"similarityBoost":0.5,"style":0,"useSpeakerBoost":true}',
		});
		expect(again.id).toBe(narrator.id);
		await setVoice(io, {
			provider: "elevenlabs",
			providerVoiceId: "voice-de",
			lang: "de",
			displayName: "Deutsche Stimme",
			settingsJson: null,
		});
		expect((await listVoices(io, "en")).map((voice) => voice.displayName)).toEqual([
			"Narrator Voice 2",
		]);
		expect(await listVoices(io, null)).toHaveLength(2);

		const manifest = await manifestOf();
		await setCastMember(io, {
			storyId: manifest.storyId,
			lang: "en",
			character: "Narrator",
			voiceId: narrator.id,
		});
		// Reassigning the same character is an upsert, not a second row.
		await setCastMember(io, {
			storyId: manifest.storyId,
			lang: "en",
			character: "Narrator",
			voiceId: narrator.id,
		});
		expect(await listCast(io, manifest.storyId, "en")).toEqual([
			{
				character: "Narrator",
				voiceId: narrator.id,
				displayName: "Narrator Voice 2",
				providerVoiceId: "voice-narrator",
			},
		]);
	});

	it("script --apply: stores script_json and bumps text_version; the voice step reads it back", async () => {
		const manifest = await manifestOf();
		const script = {
			lines: [{ speaker: "Narrator", tone: "calm", pause_after_ms: 500, text: RETOLD_TEXT }],
		};
		const result = await applyScript(io, manifest, 1, script);
		expect(result).toMatchObject({
			chapterNumber: 1,
			lines: 1,
			versionBumped: true,
			textVersion: 4,
		});
		expect(
			JSON.parse(
				(
					await one<{ script_json: string }>(
						"SELECT script_json FROM chapter_i18n WHERE lang = 'en'",
					)
				).script_json,
			),
		).toEqual(script);
		expect(await loadScript(io, await manifestOf(), 1)).toEqual(script);
	});

	it("localize --apply: inserts the German version and chapter, re-applying updates in place and resets the sign-off", async () => {
		const manifest = await manifestOf();
		const draft = {
			story: {
				title: "Die singende Muehle",
				slug: DE_SLUG,
				summary: "Ein Mueller und sein Bach.",
				about_block: "Ueber dieses Maerchen.",
				seo_title: "Die singende Muehle",
				seo_desc: "Ein sanftes Maerchen.",
			},
			chapters: [
				{
					number: 1,
					title: "Die Muehle",
					recap: null,
					text: "Vor langer Zeit lebte ein Mueller am Bach.",
				},
			],
		};
		expect(await applyLocalization(io, manifest, "de", draft)).toEqual({ appliedChapters: 1 });
		const first = await one<{ slug: string; status: string; edited_by: string | null }>(
			"SELECT slug, status, edited_by FROM story_i18n WHERE story_id = ? AND lang = 'de'",
			manifest.storyId,
		);
		expect(first).toEqual({ slug: DE_SLUG, status: "draft", edited_by: null });
		// One chapters row, two language rows.
		expect(await count("chapters", "story_id = ?", manifest.storyId)).toBe(1);
		expect(await count("chapter_i18n")).toBe(2);

		await env.DB.prepare(
			"UPDATE story_i18n SET reviewed_by = 'Old', reviewed_at = 1 WHERE story_id = ? AND lang = 'de'",
		)
			.bind(manifest.storyId)
			.run();
		await applyLocalization(io, await manifestOf(), "de", {
			...draft,
			story: { ...draft.story, title: "Die singende Muehle (neu)" },
			chapters: [
				{ ...draft.chapters[0], text: "Vor langer, langer Zeit lebte ein Mueller am Bach." },
			],
		});
		expect(
			await one(
				"SELECT title, slug, reviewed_by, reviewed_at FROM story_i18n WHERE story_id = ? AND lang = 'de'",
				manifest.storyId,
			),
		).toEqual({
			title: "Die singende Muehle (neu)",
			slug: DE_SLUG,
			reviewed_by: null,
			reviewed_at: null,
		});
		expect(await count("chapter_i18n")).toBe(2);
	});

	it("the audio, cover and bookends fact queries run against the real schema", async () => {
		const manifest = await manifestOf();
		const bookends = await loadBookendFacts(io, manifest.storyId, "en");
		expect(bookends.story).toMatchObject({
			type: "tale",
			title: "The Singing Mill",
			status: "draft",
		});
		expect(bookends.chapters).toHaveLength(1);
		const cover = await loadCoverFacts(io, manifest.storyId, "en");
		expect(cover.story).toMatchObject({ slug: SLUG, status: "draft" });
		expect(cover.chapters).toHaveLength(1);
		expect(cover.chapters[0].chapter_i18n_id).toBe(
			manifest.rowIds.chapterI18nIds["1:en"] ?? cover.chapters[0].chapter_i18n_id,
		);
		// A language without a version yields null, not an error.
		expect((await loadCoverFacts(io, manifest.storyId, "fr")).story).toBeNull();
	});

	/** The state publish expects after voice, master, qa and an approved cover. */
	async function seedAudioAndCover(): Promise<Manifest> {
		let manifest = await manifestOf();
		const master = new Uint8Array([1, 2, 3, 1]);
		const masterKey = `pipeline/${SLUG}/en/master/ch1.mp3`;
		await privateStore.put(masterKey, master, "audio/mpeg");
		const digest = sha256Hex(master);
		const done = { status: "done" as const, inputHash: "x" };
		manifest = structuredClone(manifest);
		manifest.steps.voice = { doneAt: "2026-12-01T00:00:00.000Z", blocked: null, mode: "dialogue" };
		manifest = upsertItem(manifest, "master:ch1", {
			...done,
			costMicrosUsd: 10,
			output: {
				masterKey,
				masterDigest: digest,
				bytes: master.length,
				timings: [{ kind: "line", line: 1, speaker: "Narrator", startS: 0, endS: 50 }],
				bookends: {
					approvalDigest: approved.digest,
					intro: { segmentKey: "i", textSha256: bookendTextDigest(approved.intro) },
					outro: { segmentKey: "o", textSha256: bookendTextDigest(approved.outro) },
				},
			},
		});
		manifest = upsertItem(manifest, "bookends:approval:ch1", {
			...done,
			output: { ...approved },
		});
		manifest = upsertItem(manifest, "qa:ch1", {
			...done,
			inputHash: digest,
			costMicrosUsd: 100,
			output: {
				passed: true,
				masterDigest: digest,
				finalLufs: -16,
				finalTruePeakDbtp: -1.6,
				finalDurationS: 59.6,
			},
		});
		manifest = upsertItem(manifest, "voice:ch1:chunk:1", {
			...done,
			costMicrosUsd: 1000,
			output: { segmentKey: "k", model: "dialogue-model-recorded" },
		});
		// An approved cover: master in the private bucket, the approval bound to its digest.
		const coverMasterBytes = new Uint8Array([9, 9, 9]);
		await privateStore.put(`pipeline/${SLUG}/cover/v1.png`, coverMasterBytes, "image/png");
		manifest = upsertItem(manifest, "source:artifact", { ...done, output: null });
		manifest = upsertItem(manifest, "cover:image", {
			...done,
			output: {
				current: 1,
				candidates: [
					{
						version: 1,
						masterKey: `pipeline/${SLUG}/cover/v1.png`,
						sha256: sha256Hex(coverMasterBytes),
						inputHash: "h",
						fallback: false,
						readLines: [],
						styleId: "s",
						styleVersion: 1,
						model: "m",
						alt: "A mill by a stream",
						createdAt: "2026-12-01T00:00:00.000Z",
					},
				],
			},
		});
		manifest = upsertItem(manifest, "cover:approval", {
			...done,
			output: {
				version: 1,
				sha256: sha256Hex(coverMasterBytes),
				approvedBy: "Sim",
				approvedAt: 1_800_000_000_000,
				alt: "A mill by a stream",
			},
		});
		await writeManifest(io.state, manifest);
		return manifest;
	}

	it("publish (en): audio row, statuses, reviewer, cover version; a re-run converges on the same rows", async () => {
		const manifest = await seedAudioAndCover();
		const result = await runPublish(io, manifest, {
			lang: "en",
			editedBy: "Sim",
			approvedBy: "Sim",
			reviewedBy: "Native Reviewer",
			allowOutOfRange: true,
			dryRun: false,
		});
		expect(result.gates).toEqual([]);
		expect(result.refused).toBe(false);
		expect(result.versionStatus).toBe("published");

		const story = await one<{ status: string }>(
			"SELECT status FROM stories WHERE id = ?",
			manifest.storyId,
		);
		expect(story.status).toBe("published");
		expect(
			await one<Record<string, unknown>>(
				"SELECT status, edited_by, reviewed_by, cover_version, cover_alt, cover_approved_by, cover_approved_at FROM story_i18n WHERE story_id = ? AND lang = 'en'",
				manifest.storyId,
			),
		).toEqual({
			status: "published",
			edited_by: "Sim",
			reviewed_by: "Native Reviewer",
			cover_version: 1,
			cover_alt: "A mill by a stream",
			cover_approved_by: "Sim",
			cover_approved_at: 1_800_000_000_000,
		});
		const reviewedAt = await one<{ reviewed_at: number | null }>(
			"SELECT reviewed_at FROM story_i18n WHERE story_id = ? AND lang = 'en'",
			manifest.storyId,
		);
		expect(reviewedAt.reviewed_at).toBeGreaterThan(0);
		expect(await one("SELECT status FROM chapter_i18n WHERE lang = 'en'")).toEqual({
			status: "published",
		});

		const audio = await one<Record<string, unknown>>("SELECT * FROM audio_assets");
		expect(audio).toMatchObject({
			version: 1,
			status: "ready",
			r2_key: `en/${SLUG}/ch1-v1.mp3`,
			bytes: 4,
			duration_s: 60,
			content_type: "audio/mpeg",
			lufs: -16,
			provider: "elevenlabs",
			model: "dialogue-model-recorded",
			approved_by: "Sim",
		});
		expect(JSON.parse(String(audio.timings_json)).lines).toHaveLength(1);
		expect(Number(audio.cost_micros_usd)).toBe(1110);
		// Free tale chapter: public AND private copy; the cover's five files too.
		expect(publicStore.objects.has(`en/${SLUG}/ch1-v1.mp3`)).toBe(true);
		expect(
			[...publicStore.objects.keys()].filter((key) => key.startsWith("covers/en/")),
		).toHaveLength(5);
		expect(fetchCalls.at(-1)?.body).toMatchObject({
			tags: expect.arrayContaining([`story:${manifest.storyId}`]),
		});

		// Re-run (a retry after a partial failure): same version, same row.
		await runPublish(io, await manifestOf(), {
			lang: "en",
			editedBy: "Sim",
			approvedBy: "Sim",
			allowOutOfRange: true,
			dryRun: false,
		});
		expect(await count("audio_assets")).toBe(1);
		// A re-publish without the flag keeps the recorded sign-off.
		expect(
			await one(
				"SELECT status, reviewed_by FROM story_i18n WHERE story_id = ? AND lang = 'en'",
				manifest.storyId,
			),
		).toEqual({ status: "published", reviewed_by: "Native Reviewer" });
	});

	it("publish (de): beta without a reviewer, published once a reviewer signs off", async () => {
		const manifest = await manifestOf();
		const base = {
			lang: "de",
			editedBy: "Sim",
			approvedBy: "Sim",
			allowOutOfRange: true,
			dryRun: false,
		};
		const beta = await runPublish(io, manifest, base);
		expect(beta.refused).toBe(false);
		expect(beta.versionStatus).toBe("beta");
		expect(
			await one(
				"SELECT status, reviewed_by FROM story_i18n WHERE story_id = ? AND lang = 'de'",
				manifest.storyId,
			),
		).toEqual({ status: "beta", reviewed_by: null });

		const live = await runPublish(io, await manifestOf(), { ...base, reviewedBy: "Sandmann" });
		expect(live.versionStatus).toBe("published");
		expect(
			await one(
				"SELECT status, reviewed_by FROM story_i18n WHERE story_id = ? AND lang = 'de'",
				manifest.storyId,
			),
		).toEqual({ status: "published", reviewed_by: "Sandmann" });
		expect(await one("SELECT status FROM chapter_i18n WHERE lang = 'de'")).toEqual({
			status: "published",
		});
	});

	it("status: reads every manifest and the publish-gate facts from the real tables", async () => {
		const reports = await runStatus(io);
		expect(reports.map((report) => `${report.slug}/${report.lang}`).sort()).toEqual([
			`${SLUG}/de`,
			`${SLUG}/en`,
		]);
	});

	it("rename-slug: moves the German address and is idempotent", async () => {
		const manifest = await manifestOf();
		const result = await runRenameSlug(io, {
			lang: "de",
			oldSlug: DE_SLUG,
			newSlug: DE_SLUG_RENAMED,
		});
		expect(result).toMatchObject({ storyId: manifest.storyId, alreadyRenamed: false });
		expect(
			await one("SELECT slug FROM story_i18n WHERE story_id = ? AND lang = 'de'", manifest.storyId),
		).toEqual({ slug: DE_SLUG_RENAMED });
		expect(
			await runRenameSlug(io, { lang: "de", oldSlug: DE_SLUG, newSlug: DE_SLUG_RENAMED }),
		).toMatchObject({
			alreadyRenamed: true,
		});
	});

	it("the run exercised every kind of statement the steps issue", () => {
		// Guards the test itself: if a step stopped issuing one of these (or
		// the flow above silently skipped it), the census fails.
		const sqls = executed.map((statement) => statement.sql.replace(/\s+/g, " ").trim());
		const expected = [
			/^INSERT INTO stories /,
			/^UPDATE stories SET type = /,
			/^UPDATE stories SET updated_at = /,
			/^UPDATE stories SET status = 'published'/,
			/^INSERT INTO chapters /,
			/^INSERT INTO story_i18n /,
			/^UPDATE story_i18n SET title = .*status = 'draft'/,
			/^UPDATE story_i18n SET status = \?, edited_by = COALESCE\(\?, edited_by\), reviewed_by = /,
			/^UPDATE story_i18n SET status = \?, edited_by = COALESCE\(\?, edited_by\), (?!reviewed_by)/,
			/^UPDATE story_i18n SET cover_version = /,
			/^UPDATE story_i18n SET slug = /,
			/^INSERT INTO chapter_i18n /,
			/^UPDATE chapter_i18n SET title = /,
			/^UPDATE chapter_i18n SET similarity_flag = /,
			/^UPDATE chapter_i18n SET script_json = /,
			/^UPDATE chapter_i18n SET status = /,
			/^INSERT INTO story_restrictions /,
			/^UPDATE story_restrictions SET /,
			/^INSERT INTO voices /,
			/^UPDATE voices SET /,
			/^INSERT INTO story_cast /,
			/^INSERT INTO audio_assets /,
			/^SELECT MAX\(version\) AS max_version FROM audio_assets/,
			/^SELECT collection_id FROM story_collections/,
		];
		for (const pattern of expected) {
			expect(
				sqls.some((sql) => pattern.test(sql)),
				String(pattern),
			).toBe(true);
		}
		expect(sqls.length).toBeGreaterThan(70);
	});
});
