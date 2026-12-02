import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type PipelineConfig, pipelineFileSchema } from "../../pipeline/config";
import type { D1Database, PipelineIo } from "../../pipeline/context";
import { createManifest, type Manifest, setStepState } from "../../pipeline/io/manifest";
import type { StateStore } from "../../pipeline/io/store";
import {
	approveBookends,
	bookendsApprovalKey,
	bookendsStatusLines,
	bookendsWorkFile,
	readApprovedBookends,
	runBookends,
} from "../../pipeline/steps/bookends";

const SLUG = "zz-bookends-test";
const WORK = join(import.meta.dirname, "../../pipeline/work");

let userMessages: string[];
let systemMessages: string[];
let replies: Array<{ intro: string; outro: string }>;

function memoryState(): StateStore {
	const files = new Map<string, string>();
	return {
		read: async (key) => files.get(key) ?? null,
		write: async (key, contents) => {
			files.set(key, contents);
		},
		list: async (prefix) => [...files.keys()].filter((k) => k.startsWith(prefix)).sort(),
	};
}

type Fixture = { type: "tale" | "book"; status: string; chapters: number };

function fakeD1(fixture: Fixture): D1Database {
	return {
		rows: async (statement) => {
			if (statement.sql.includes("FROM stories s JOIN story_i18n")) {
				return [{ type: fixture.type, title: "The Test Tale", status: fixture.status }] as never;
			}
			return Array.from({ length: fixture.chapters }, (_, i) => ({
				number: i + 1,
				title: `Chapter ${i + 1}`,
				text_md: `Text of chapter ${i + 1}.`,
			})) as never;
		},
		execute: async () => [],
	};
}

function config(overrides: Record<string, string> = {}): PipelineConfig {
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
		LLM_API_KEY: "key",
		LLM_BASE_URL: "https://openrouter.test/api/v1",
		LLM_MODEL: "openai/gpt-6-luna",
		...overrides,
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

function buildIo(fixture: Fixture, overrides: Record<string, string> = {}): PipelineIo {
	const cfg = config(overrides);
	const unused = () => {
		throw new Error("unused store");
	};
	const store = {
		put: unused,
		get: unused,
		getText: unused,
		head: unused,
		delete: unused,
		listKeys: unused,
	} as never;
	return {
		config: cfg,
		d1: fakeD1(fixture),
		privateStore: store,
		publicStore: store,
		state: memoryState(),
		elevenlabs: null,
		llm: { baseUrl: cfg.LLM_BASE_URL, apiKey: "key", model: cfg.LLM_MODEL },
	};
}

function manifestFor(type: "tale" | "book", lang = "en", approved = true): Manifest {
	let manifest = createManifest({
		storySlug: SLUG,
		lang,
		originLang: "en",
		storyType: type,
		chapterNumbers: type === "book" ? [1, 2, 3] : [1],
	});
	if (approved) {
		manifest = setStepState(manifest, lang === "en" ? "retell" : "localize", { done: true });
	}
	return manifest;
}

beforeEach(() => {
	userMessages = [];
	systemMessages = [];
	replies = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init: { body: string }) => {
			const body = JSON.parse(init.body) as {
				model: string;
				messages: Array<{ role: string; content: string }>;
			};
			systemMessages.push(`${body.model}\n${body.messages[0].content}`);
			userMessages.push(body.messages[1].content);
			const reply = replies.shift() ?? {
				intro: "Welcome to tonight's story.",
				outro: "Sleep well. Goodnight.",
			};
			return new Response(
				JSON.stringify({
					choices: [{ message: { content: JSON.stringify(reply) } }],
					usage: { prompt_tokens: 1000, completion_tokens: 80 },
				}),
				{ status: 200 },
			);
		}),
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	rmSync(join(WORK, SLUG), { recursive: true, force: true });
});

describe("bookends step", () => {
	it("drafts a tale, writes the work file, keeps it without --redo", async () => {
		const io = buildIo({ type: "tale", status: "published", chapters: 1 });
		const { manifest, result } = await runBookends(io, manifestFor("tale"), {
			episodes: null,
			redo: false,
			dryRun: false,
		});
		expect(result.chapters[0]).toMatchObject({ chapter: 1, position: "tale", status: "drafted" });
		const file = JSON.parse(readFileSync(bookendsWorkFile(SLUG, "en"), "utf8"));
		expect(file.chapters["1"].intro).toBe("Welcome to tonight's story.");
		expect(manifest.costs.totalMicrosUsd).toBeGreaterThan(0);
		expect(systemMessages[0]).toContain("English");
		expect(systemMessages[0]).toContain("Text of chapter 1.");

		const again = await runBookends(io, manifest, { episodes: null, redo: false, dryRun: false });
		expect(again.result.chapters[0].status).toBe("kept");
		expect(userMessages).toHaveLength(1);
		await runBookends(io, manifest, { episodes: null, redo: true, dryRun: false });
		expect(userMessages).toHaveLength(2);
	});

	it("refuses when the language text is not approved", async () => {
		const io = buildIo({ type: "tale", status: "draft", chapters: 1 });
		await expect(
			runBookends(io, manifestFor("tale", "de", false), {
				episodes: null,
				redo: false,
				dryRun: false,
			}),
		).rejects.toThrow(/not approved/);
		expect(userMessages).toHaveLength(0);
	});

	it("drafts every book chapter with the right positions, or just the selected", async () => {
		const io = buildIo({ type: "book", status: "published", chapters: 3 });
		const { result } = await runBookends(io, manifestFor("book"), {
			episodes: null,
			redo: false,
			dryRun: false,
		});
		expect(result.chapters.map((c) => c.position)).toEqual(["first", "middle", "last"]);
		expect(systemMessages[1]).toContain("middle episode");
		expect(systemMessages[1]).toContain("next time");
		rmSync(join(WORK, SLUG), { recursive: true, force: true });
		const one = await runBookends(io, manifestFor("book"), {
			episodes: [3],
			redo: false,
			dryRun: false,
		});
		expect(one.result.chapters.map((c) => c.chapter)).toEqual([3]);
		await expect(
			runBookends(io, manifestFor("book"), { episodes: [9], redo: false, dryRun: true }),
		).rejects.toThrow(/episode 9/);
	});

	it("dry run calls no model and writes nothing", async () => {
		const io = buildIo({ type: "tale", status: "published", chapters: 1 });
		const { result } = await runBookends(io, manifestFor("tale"), {
			episodes: null,
			redo: false,
			dryRun: true,
		});
		expect(result.prompt).toContain("The Test Tale");
		expect(userMessages).toHaveLength(0);
		expect(existsSync(bookendsWorkFile(SLUG, "en"))).toBe(false);
	});

	it("uses LLM_MODEL_BOOKENDS, falling back to the retell model", async () => {
		const io = buildIo(
			{ type: "tale", status: "published", chapters: 1 },
			{ LLM_MODEL_RETELL: "openai/gpt-6.2-sol" },
		);
		await runBookends(io, manifestFor("tale"), { episodes: null, redo: false, dryRun: false });
		expect(systemMessages[0].startsWith("openai/gpt-6.2-sol")).toBe(true);
		rmSync(join(WORK, SLUG), { recursive: true, force: true });
		const io2 = buildIo(
			{ type: "tale", status: "published", chapters: 1 },
			{ LLM_MODEL_RETELL: "openai/gpt-6.2-sol", LLM_MODEL_BOOKENDS: "openai/gpt-4.1" },
		);
		await runBookends(io2, manifestFor("tale"), { episodes: null, redo: false, dryRun: false });
		expect(systemMessages[1].startsWith("openai/gpt-4.1")).toBe(true);
	});

	it("approval is bound to the text: editing invalidates it", async () => {
		const io = buildIo({ type: "tale", status: "published", chapters: 1 });
		const manifest0 = manifestFor("tale");
		expect((await readApprovedBookends(io, manifest0, 1)).ok).toBe(false);
		const { manifest } = await runBookends(io, manifest0, {
			episodes: null,
			redo: false,
			dryRun: false,
		});
		expect(bookendsStatusLines(manifest, [1])).toEqual(["bookends ch1: draft (not approved)"]);

		await expect(
			approveBookends(io, manifest, { episodes: null, approvedBy: " " }),
		).rejects.toThrow(/approved-by/);
		const { manifest: approved } = await approveBookends(io, manifest, {
			episodes: null,
			approvedBy: "Test Approver",
		});
		expect(approved.items[bookendsApprovalKey(1)].status).toBe("done");
		const lookup = await readApprovedBookends(io, approved, 1);
		expect(lookup).toMatchObject({
			ok: true,
			bookends: { intro: "Welcome to tonight's story.", approvedBy: "Test Approver" },
		});
		expect(bookendsStatusLines(approved, [1])).toEqual(["bookends ch1: approved by Test Approver"]);

		// Whitespace-only edit keeps the approval; a wording edit breaks it.
		const path = bookendsWorkFile(SLUG, "en");
		const file = JSON.parse(readFileSync(path, "utf8"));
		file.chapters["1"].outro = `  ${file.chapters["1"].outro}  `;
		writeFileSync(path, JSON.stringify(file));
		expect((await readApprovedBookends(io, approved, 1)).ok).toBe(true);
		file.chapters["1"].outro = "Sleep tight, little one.";
		writeFileSync(path, JSON.stringify(file));
		const stale = await readApprovedBookends(io, approved, 1);
		expect(stale).toMatchObject({ ok: false });
		expect(JSON.stringify(stale)).toContain("edited since approval");
		expect(bookendsStatusLines(approved, [1])).toEqual(["bookends ch1: edited since approval"]);

		// Another machine: no work file — the snapshot is trusted.
		rmSync(join(WORK, SLUG), { recursive: true, force: true });
		expect((await readApprovedBookends(io, approved, 1)).ok).toBe(true);
		expect(bookendsStatusLines(approved, [1, 2])[1]).toBe("bookends ch2: missing");
	});

	it("approval refuses hard failures and approves nothing", async () => {
		const io = buildIo({ type: "book", status: "published", chapters: 3 });
		replies = [
			{ intro: "Welcome.", outro: "Next time, more. Goodnight." },
			{ intro: "WELCOME BACK", outro: "Goodnight." },
			{ intro: "Welcome.", outro: "Goodnight." },
		];
		const { manifest } = await runBookends(io, manifestFor("book"), {
			episodes: null,
			redo: false,
			dryRun: false,
		});
		await expect(
			approveBookends(io, manifest, { episodes: null, approvedBy: "Test Approver" }),
		).rejects.toThrow(/chapter 2: the intro shouts/);
		expect(Object.keys(manifest.items).some((k) => k.startsWith("bookends:approval"))).toBe(false);
		// Chapters can be approved one by one.
		const { manifest: partial } = await approveBookends(io, manifest, {
			episodes: [1],
			approvedBy: "Test Approver",
		});
		expect((await readApprovedBookends(io, partial, 1)).ok).toBe(true);
		const missing = await readApprovedBookends(io, partial, 3);
		expect(missing.ok).toBe(false);
	});
});
