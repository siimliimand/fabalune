import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	assertEnvironmentsDistinct,
	loadPipelineConfig,
	type PipelineConfig,
	pipelineFileSchema,
} from "../../pipeline/config";
import type { D1Database, ObjectStore, PipelineIo } from "../../pipeline/context";
import { assertSlug, confirmMutation, SLUG_PATTERN } from "../../pipeline/env";
import type { D1Statement } from "../../pipeline/io/d1-rest";
import { manifestKey, writeManifest } from "../../pipeline/io/manifest";
import { r2ObjectUrl } from "../../pipeline/io/r2-s3";
import {
	composeChapterText,
	readRecaps,
	recapForGate,
	splitChapterText,
	writeRecaps,
} from "../../pipeline/io/recaps";
import { dirStateStore } from "../../pipeline/io/store";
import { runSource } from "../../pipeline/steps/source";
import { findBracketTags, validateScript } from "../../src/lib/pipeline/script";

let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "fabaluna-hardening-"));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

const BASE_ENV = {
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
};

describe("dirStateStore.list (Dirent.parentPath is a full path)", () => {
	it("returns store-relative keys that read back", async () => {
		const store = dirStateStore(dir);
		await store.write("pipeline/a-story/en/manifest.json", "{}");
		await store.write("pipeline/b-story/de/manifest.json", "{}");
		await store.write("other/x.json", "{}");
		const keys = await store.list("pipeline/");
		expect(keys).toEqual([
			"pipeline/a-story/en/manifest.json",
			"pipeline/b-story/de/manifest.json",
		]);
		for (const key of keys) {
			expect(await store.read(key)).toBe("{}");
		}
	});

	it("an absent prefix lists nothing", async () => {
		expect(await dirStateStore(dir).list("pipeline/")).toEqual([]);
	});
});

describe("r2ObjectUrl", () => {
	it("is a no-op for validated keys and encodes each segment otherwise", () => {
		expect(r2ObjectUrl("https://x/b", "pipeline/a-story/en/ch1.mp3")).toBe(
			"https://x/b/pipeline/a-story/en/ch1.mp3",
		);
		expect(r2ObjectUrl("https://x/b", "a b/c?d#e")).toBe("https://x/b/a%20b/c%3Fd%23e");
	});
});

describe("slug validation", () => {
	it("accepts the existing slug shapes", () => {
		for (const slug of ["hansel-and-gretel", "the-three-little-pigs", "seed-oz-1", "a1"]) {
			expect(SLUG_PATTERN.test(slug)).toBe(true);
		}
	});

	it("rejects anything else, naming the rule", () => {
		for (const slug of ["Hansel", "a--b", "-a", "a-", "a/b", "../x", "a b", "", "ä"]) {
			expect(() => assertSlug(slug)).toThrow(/invalid slug/);
		}
	});
});

describe("production target safety", () => {
	const never = { isTTY: true, ask: async () => "" };

	it("staging never asks", async () => {
		await expect(
			confirmMutation("staging", "publish x", { yes: false }, { isTTY: false, ask: never.ask }),
		).resolves.toBeUndefined();
	});

	it("an interactive production run must type the environment name", async () => {
		await expect(
			confirmMutation(
				"production",
				"publish x",
				{ yes: false },
				{
					isTTY: true,
					ask: async () => "production",
				},
			),
		).resolves.toBeUndefined();
		await expect(
			confirmMutation(
				"production",
				"publish x",
				{ yes: true },
				{ isTTY: true, ask: async () => "y" },
			),
		).rejects.toThrow(/not confirmed/);
	});

	it("a non-interactive production run needs --yes", async () => {
		await expect(
			confirmMutation("production", "publish x", { yes: false }, { isTTY: false, ask: never.ask }),
		).rejects.toThrow(/--yes/);
		await expect(
			confirmMutation("production", "publish x", { yes: true }, { isTTY: false, ask: never.ask }),
		).resolves.toBeUndefined();
	});

	it("equal staging/production database ids fail the config load", async () => {
		const file = join(dir, ".env.pipeline");
		const lines = Object.entries({ ...BASE_ENV, D1_DATABASE_ID_PRODUCTION: "db-staging" }).map(
			([key, value]) => `${key}=${value}`,
		);
		await writeFile(file, lines.join("\n"));
		expect(() => loadPipelineConfig("staging", file)).toThrow(
			/D1_DATABASE_ID_STAGING equals D1_DATABASE_ID_PRODUCTION/,
		);
		expect(() =>
			assertEnvironmentsDistinct(
				pipelineFileSchema.parse({ ...BASE_ENV, R2_PUBLIC_BUCKET_PRODUCTION: "pub-s" }),
			),
		).toThrow(/R2_PUBLIC_BUCKET/);
		expect(() => assertEnvironmentsDistinct(pipelineFileSchema.parse(BASE_ENV))).not.toThrow();
	});
});

describe("script bracket audio tags", () => {
	const line = (text: string) => ({ speaker: "Narrator", tone: "warm", pause_after_ms: 0, text });

	it("rejects [tags] and stray brackets in line text", () => {
		const script = {
			lines: [line("Once upon a time."), line("[whispers] Hush now."), line("A stray ] here.")],
		};
		expect(findBracketTags(script)).toEqual([
			{ line: 2, tag: "[whispers]" },
			{ line: 3, tag: "]" },
		]);
		const verdict = validateScript(script, [{ character: "Narrator", voiceId: "v" }]);
		expect(verdict.ok).toBe(false);
		if (!verdict.ok) {
			expect(verdict.problems).toContainEqual({ kind: "bracket_tag", line: 2, tag: "[whispers]" });
		}
	});

	it("plain prose passes", () => {
		expect(findBracketTags({ lines: [line("“Hello,” said the pig (softly).")] })).toEqual([]);
	});
});

describe("recaps", () => {
	it("compose/split round-trips; chapter 1 never carries one", () => {
		const stored = composeChapterText(2, " So far, the pigs left home. ", "Then the wolf came.");
		expect(stored).toBe("So far, the pigs left home.\n\nThen the wolf came.");
		expect(splitChapterText(stored, "So far, the pigs left home.")).toEqual({
			recap: "So far, the pigs left home.",
			text: "Then the wolf came.",
		});
		expect(composeChapterText(1, "ignored", "Text.")).toBe("Text.");
	});

	it("records recaps per story-language and gates on the stored text", async () => {
		const store = dirStateStore(dir);
		await writeRecaps(store, "oz", "en", [
			{ number: 1, recap: null },
			{ number: 2, recap: "Dorothy met the Scarecrow." },
			{ number: 3, recap: "  " },
		]);
		const recaps = await readRecaps(store, "oz", "en");
		expect(recaps).toEqual({ "2": "Dorothy met the Scarecrow." });
		expect(recapForGate(recaps, 2, "Dorothy met the Scarecrow.\n\nText")).toBe(
			"Dorothy met the Scarecrow.",
		);
		expect(recapForGate(recaps, 2, "Text without it")).toBeNull();
		expect(recapForGate(recaps, 3, "Text")).toBeNull();
	});
});

describe("source refresh keeps the publication status", () => {
	it("re-running source on an existing story never writes status", async () => {
		const executed: D1Statement[] = [];
		const d1: D1Database = {
			rows: async (statement) =>
				(/FROM stories WHERE id/.test(statement.sql)
					? [{ id: "existing" }]
					: /FROM story_i18n/.test(statement.sql)
						? [{ story_id: "existing" }]
						: []) as never[],
			execute: async (input) => {
				executed.push(...(Array.isArray(input) ? input : [input]));
				return [];
			},
		};
		const objects = new Map<string, unknown>();
		const store = {
			put: async (key: string, body: unknown) => {
				objects.set(key, body);
			},
		} as unknown as ObjectStore;
		const state = dirStateStore(dir);
		const io = {
			config: { resolved: {} } as unknown as PipelineConfig,
			d1,
			privateStore: store,
			publicStore: store,
			state,
			elevenlabs: null,
			llm: null,
		} satisfies PipelineIo;
		const file = join(dir, "source.txt");
		await writeFile(file, "Once upon a time there were three pigs.");
		// An existing manifest (same predetermined ids).
		const { createManifest } = await import("../../pipeline/io/manifest");
		await writeManifest(
			state,
			createManifest({
				storySlug: "pigs",
				lang: "en",
				originLang: "en",
				storyType: "tale",
				chapterNumbers: [1],
			}),
		);
		expect(await state.read(manifestKey("pigs", "en"))).not.toBeNull();
		await runSource(io, {
			slug: "pigs",
			file,
			collection: "Jacobs",
			ref: "ref",
			author: null,
			ageMin: 3,
			ageMax: 7,
			kind: "tale",
			freeChapters: 1,
			chapters: 1,
			originLang: "en",
			notes: "PD",
			restrictions: [],
		});
		const update = executed.find((statement) => statement.sql.startsWith("UPDATE stories"));
		expect(update).toBeDefined();
		expect(update?.sql).not.toMatch(/status/);
	});
});
