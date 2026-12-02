import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type PipelineConfig, pipelineFileSchema } from "../../pipeline/config";
import type { D1Database, ObjectStore, PipelineIo } from "../../pipeline/context";
import type { D1Statement } from "../../pipeline/io/d1-rest";
import { createManifest, type Manifest, setStepState } from "../../pipeline/io/manifest";
import type { StateStore } from "../../pipeline/io/store";
import {
	approveCover,
	ensureBrief,
	placeCover,
	publishCover,
	readApproval,
	readImageOutput,
	runCover,
} from "../../pipeline/steps/cover";
import { uploadPublished } from "../../pipeline/steps/publish";

// add-story-covers: the cover step over in-memory fakes and a mocked
// OpenRouter — generation, the title check and fallback, no silent
// regeneration, episode briefs, approval binding and placement.

const SLUG = "zz-cover-test-tale";
const BOOK = "zz-cover-test-book";
const WORK = join(import.meta.dirname, "../../pipeline/work");

let png: Uint8Array;
let events: string[];
let ocrQueue: string[][];
let imageCalls: string[];
let chatCalls: string[];

beforeAll(async () => {
	png = new Uint8Array(
		await sharp({ create: { width: 96, height: 96, channels: 3, background: "#88aa66" } })
			.png()
			.toBuffer(),
	);
});

function memoryState(): StateStore & { files: Map<string, string> } {
	const files = new Map<string, string>();
	return {
		files,
		read: async (key) => files.get(key) ?? null,
		write: async (key, contents) => {
			files.set(key, contents);
		},
		list: async (prefix) => [...files.keys()].filter((key) => key.startsWith(prefix)).sort(),
	};
}

function memoryObjects(
	name: string,
): ObjectStore & { objects: Map<string, Uint8Array<ArrayBuffer>> } {
	const objects = new Map<string, Uint8Array<ArrayBuffer>>();
	return {
		objects,
		put: async (key, body) => {
			events.push(`put:${name}:${key}`);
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
		head: async (key) => (objects.has(key) ? { bytes: 1, contentType: "image/png" } : null),
		delete: async (key) => {
			objects.delete(key);
		},
		listKeys: async (prefix) => [...objects.keys()].filter((key) => key.startsWith(prefix)),
	};
}

type Fixture = {
	type: "tale" | "book";
	title: string;
	status: string;
	chapters: Array<{ number: number; title: string; text: string; status?: string }>;
};

function fakeD1(fixture: Fixture): D1Database & { executed: D1Statement[] } {
	const executed: D1Statement[] = [];
	return {
		executed,
		rows: async (statement) => {
			if (statement.sql.includes("FROM stories s JOIN story_i18n")) {
				return [
					{ type: fixture.type, title: fixture.title, slug: "slug-x", status: fixture.status },
				] as never;
			}
			if (statement.sql.includes("FROM chapters c JOIN chapter_i18n")) {
				return fixture.chapters.map((chapter) => ({
					number: chapter.number,
					chapter_i18n_id: `ci-${chapter.number}`,
					title: chapter.title,
					text_md: chapter.text,
					status: chapter.status ?? fixture.status,
				})) as never;
			}
			return [] as never;
		},
		execute: async (statements) => {
			const list = Array.isArray(statements) ? statements : [statements];
			for (const statement of list) {
				events.push(`d1:${statement.sql.split(" ").slice(0, 2).join(" ")}`);
				executed.push(statement);
			}
			return [];
		},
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
		COVER_TITLE_RETRIES: "1",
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

function buildIo(fixture: Fixture, overrides: Record<string, string> = {}) {
	const d1 = fakeD1(fixture);
	const cfg = config(overrides);
	const io: PipelineIo = {
		config: cfg,
		d1,
		privateStore: memoryObjects("private"),
		publicStore: memoryObjects("public"),
		state: memoryState(),
		elevenlabs: null,
		llm: { baseUrl: cfg.LLM_BASE_URL, apiKey: "key", model: cfg.LLM_MODEL },
	};
	return { io, d1 };
}

function approvedManifest(slug: string, type: "tale" | "book", chapters: number[] = [1]): Manifest {
	const manifest = createManifest({
		storySlug: slug,
		lang: "en",
		originLang: "en",
		storyType: type,
		chapterNumbers: chapters,
	});
	return setStepState(manifest, "retell", { done: true });
}

function chatReply(content: unknown) {
	return new Response(
		JSON.stringify({
			choices: [{ message: { content: JSON.stringify(content) } }],
			usage: { prompt_tokens: 100, completion_tokens: 20 },
		}),
		{ status: 200 },
	);
}

const BRIEF = {
	characters: [{ name: "Hansel", description: "a boy of nine in a patched green jacket" }],
	setting: "a beech forest at dusk",
	keyObjects: ["white pebbles"],
	coverScene: "Hansel and Gretel walk hand in hand along the path.",
	mood: ["curious", "brave", "cosy"],
};

beforeEach(() => {
	events = [];
	ocrQueue = [];
	imageCalls = [];
	chatCalls = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: { body: string }) => {
			const body = JSON.parse(init.body) as Record<string, unknown>;
			if (url.endsWith("/images")) {
				imageCalls.push(String(body.prompt));
				events.push("image");
				return new Response(
					JSON.stringify({
						data: [{ b64_json: Buffer.from(png).toString("base64"), media_type: "image/png" }],
						usage: { cost: 0.045 },
					}),
					{ status: 200 },
				);
			}
			if (url.endsWith("/chat/completions")) {
				const messages = body.messages as Array<{ role: string; content: unknown }>;
				const first = messages[0];
				if (Array.isArray(first.content)) {
					chatCalls.push("ocr");
					return chatReply({ lines: ocrQueue.shift() ?? [] });
				}
				const system = String(first.content);
				if (system.startsWith("You write illustration briefs")) {
					chatCalls.push("brief");
					return chatReply(BRIEF);
				}
				if (system.startsWith("You choose the cover scene")) {
					chatCalls.push("scene");
					const user = String(messages[1].content);
					const episode = user.match(/Episode (\d+):/)?.[1];
					return chatReply({ coverScene: `The scene of episode ${episode} with the children.` });
				}
				if (system.startsWith("Write the alternative text")) {
					chatCalls.push("alt");
					return chatReply({ alt: "Hänsel und Gretel: two children on a forest path" });
				}
			}
			if (url.endsWith("/api/admin/revalidate")) {
				events.push("revalidate");
				return new Response(JSON.stringify({ revalidated: true, tags: [], paths: [] }), {
					status: 200,
				});
			}
			throw new Error(`unexpected fetch ${url}`);
		}),
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	for (const slug of [SLUG, BOOK]) {
		rmSync(join(WORK, slug), { recursive: true, force: true });
	}
});

const tale: Fixture = {
	type: "tale",
	title: "Hänsel und Gretel",
	status: "published",
	chapters: [{ number: 1, title: "Hänsel und Gretel", text: "Es war einmal…" }],
};

describe("runCover", () => {
	it("refuses before the language's text is approved", async () => {
		const { io } = buildIo({ ...tale, status: "draft" });
		const manifest = createManifest({
			storySlug: SLUG,
			lang: "en",
			originLang: "en",
			storyType: "tale",
		});
		await expect(
			runCover(io, manifest, { episode: null, redo: false, dryRun: false }),
		).rejects.toThrow(/not approved yet/);
		expect(imageCalls).toHaveLength(0);
	});

	it("accepts a live language version as approved text (hand-bootstrapped translation state)", async () => {
		const { io } = buildIo(tale);
		// A de manifest without a recorded `localize` step, but the de version is published.
		const manifest = createManifest({
			storySlug: SLUG,
			lang: "de",
			originLang: "en",
			storyType: "tale",
		});
		ocrQueue.push(["Hänsel und Gretel", "fabaluna.com"]);
		const result = await runCover(io, manifest, { episode: null, redo: false, dryRun: false });
		expect(result.status).toBe("generated");
	});

	it("still refuses a draft translation without a recorded localize step", async () => {
		const { io } = buildIo({ ...tale, status: "draft" });
		const manifest = createManifest({
			storySlug: SLUG,
			lang: "de",
			originLang: "en",
			storyType: "tale",
		});
		await expect(
			runCover(io, manifest, { episode: null, redo: false, dryRun: false }),
		).rejects.toThrow(/localize/);
		expect(imageCalls).toHaveLength(0);
	});

	it("generates a candidate whose title passes the check, with cost and an alt draft", async () => {
		const { io } = buildIo(tale);
		ocrQueue.push(["Hänsel und Gretel", "fabaluna.com"]);
		const result = await runCover(io, approvedManifest(SLUG, "tale"), {
			episode: null,
			redo: false,
			dryRun: false,
		});
		expect(result.status).toBe("generated");
		expect(result.version).toBe(1);
		expect(result.fallback).toBe(false);
		expect(imageCalls).toHaveLength(1);
		expect(imageCalls[0]).toContain('Title: "Hänsel und Gretel"');
		// 0.045 for the image + priced LLM calls (brief, OCR, alt).
		expect(result.costMicros).toBeGreaterThanOrEqual(45_000);
		expect(chatCalls).toEqual(["brief", "ocr", "alt"]);
		expect(existsSync(result.imagePath ?? "")).toBe(true);
		const draft = JSON.parse(readFileSync(result.altPath ?? "", "utf8"));
		expect(draft.alt).toContain("Hänsel und Gretel");
		const stored = await io.state.read(`pipeline/${SLUG}/en/manifest.json`);
		expect(stored).toContain("cover:image");
	});

	it("never regenerates an existing candidate without --redo (no cost)", async () => {
		const { io } = buildIo(tale);
		ocrQueue.push(["Hänsel und Gretel", "fabaluna.com"]);
		const first = approvedManifest(SLUG, "tale");
		await runCover(io, first, { episode: null, redo: false, dryRun: false });
		const manifest = JSON.parse(
			(await io.state.read(`pipeline/${SLUG}/en/manifest.json`)) ?? "",
		) as Manifest;
		imageCalls = [];
		const again = await runCover(io, manifest, { episode: null, redo: false, dryRun: false });
		expect(again.status).toBe("kept");
		expect(imageCalls).toHaveLength(0);
	});

	it("falls back to the text-free picture with the title drawn in code after the retries", async () => {
		const { io } = buildIo(tale);
		// COVER_TITLE_RETRIES=1 → 2 misspelled attempts, then the fallback.
		ocrQueue.push(["Hansel und Gretel", "fabaluna.com"]);
		ocrQueue.push(["Hänsel und Grete", "fabaluna.com"]);
		ocrQueue.push(["Hänsel und Gretel", "fabaluna.com"]);
		const result = await runCover(io, approvedManifest(SLUG, "tale"), {
			episode: null,
			redo: false,
			dryRun: false,
		});
		expect(result.fallback).toBe(true);
		expect(result.attempts).toBe(3);
		expect(imageCalls).toHaveLength(3);
		expect(imageCalls[2]).toContain("WITHOUT");
		expect(imageCalls[2]).not.toContain("Title:");
		expect(result.notes.join("\n")).toMatch(/attempt 1: title check failed/);
	});

	it("dry run makes no provider calls when a brief exists", async () => {
		const { io } = buildIo(tale);
		await io.state.write(
			`pipeline/${SLUG}/cover-brief.json`,
			JSON.stringify({ ...BRIEF, episodes: {} }),
		);
		const result = await runCover(io, approvedManifest(SLUG, "tale"), {
			episode: null,
			redo: false,
			dryRun: true,
		});
		expect(result.status).toBe("dry-run");
		expect(imageCalls).toHaveLength(0);
		expect(chatCalls).toHaveLength(0);
		expect(result.prompt).toContain("Hänsel und Gretel");
	});
});

describe("ensureBrief for books (task 3.2a)", () => {
	const book: Fixture = {
		type: "book",
		title: "The Wonderful Wizard of Oz",
		status: "published",
		chapters: [1, 2, 3, 4].map((n) => ({ number: n, title: `Chapter ${n}`, text: `Text ${n}` })),
	};

	it("adds episode 4's scene without touching episodes 1–3 or the characters", async () => {
		const { io } = buildIo(book);
		const existing = {
			...BRIEF,
			episodes: {
				"01": { coverScene: "Scene one, kept as the owner edited it." },
				"02": { coverScene: "Scene two, kept as the owner edited it." },
				"03": { coverScene: "Scene three, kept as the owner edited it." },
			},
		};
		await io.state.write(`pipeline/${BOOK}/cover-brief.json`, JSON.stringify(existing));
		const facts = {
			story: { type: "book", title: book.title, slug: BOOK, status: "published" },
			chapters: book.chapters.map((c) => ({
				number: c.number,
				chapter_i18n_id: `ci-${c.number}`,
				title: c.title,
				text_md: c.text,
				status: "published",
			})),
		};
		const result = await ensureBrief(io, BOOK, facts, 4, false);
		expect(chatCalls).toEqual(["scene"]);
		expect(result.brief.characters).toEqual(BRIEF.characters);
		expect(result.brief.episodes["01"].coverScene).toBe("Scene one, kept as the owner edited it.");
		expect(result.brief.episodes["03"].coverScene).toBe(
			"Scene three, kept as the owner edited it.",
		);
		expect(result.brief.episodes["04"].coverScene).toContain("episode 4");
	});

	it("picks up an owner edit of the work file", async () => {
		const { io } = buildIo(book);
		await io.state.write(
			`pipeline/${BOOK}/cover-brief.json`,
			JSON.stringify({ ...BRIEF, episodes: {} }),
		);
		const edited = {
			...BRIEF,
			setting: "the grey Kansas prairie, edited by the owner",
			episodes: {},
		};
		const path = join(WORK, BOOK, "cover-brief.en.json");
		const { mkdirSync } = await import("node:fs");
		mkdirSync(join(WORK, BOOK), { recursive: true });
		writeFileSync(path, JSON.stringify(edited));
		const facts = {
			story: { type: "book", title: "Oz", slug: BOOK, status: "published" },
			chapters: [],
		};
		const result = await ensureBrief(io, BOOK, facts, null, false);
		expect(result.brief.setting).toContain("edited by the owner");
		expect(await io.state.read(`pipeline/${BOOK}/cover-brief.json`)).toContain(
			"edited by the owner",
		);
		expect(chatCalls).toHaveLength(0);
	});
});

describe("approval and placement", () => {
	async function generated(io: PipelineIo): Promise<Manifest> {
		ocrQueue.push(["Hänsel und Gretel", "fabaluna.com"]);
		await runCover(io, approvedManifest(SLUG, "tale"), {
			episode: null,
			redo: false,
			dryRun: false,
		});
		return JSON.parse((await io.state.read(`pipeline/${SLUG}/en/manifest.json`)) ?? "") as Manifest;
	}

	it("refuses an approval without alt text", async () => {
		const { io } = buildIo(tale);
		const manifest = await generated(io);
		await expect(
			approveCover(io, manifest, { episode: null, approvedBy: "Test Approver", alt: "  " }),
		).rejects.toThrow(/alt text is missing/);
	});

	it("binds the approval to the stored image's sha256", async () => {
		const { io } = buildIo(tale);
		const manifest = await generated(io);
		const output = readImageOutput(manifest, null);
		const key = output?.candidates[0].masterKey ?? "";
		await io.privateStore.put(key, new Uint8Array([1, 2, 3]), "image/png");
		await expect(
			approveCover(io, manifest, { episode: null, approvedBy: "Test Approver", alt: null }),
		).rejects.toThrow(/sha256 mismatch/);
	});

	it("publishes a live version's cover: files first, then D1, then revalidation", async () => {
		const { io, d1 } = buildIo(tale);
		const manifest = await generated(io);
		const { manifest: approved } = await approveCover(io, manifest, {
			episode: null,
			approvedBy: "Test Approver",
			alt: null,
		});
		events = [];
		const placed = await publishCover(io, approved, null);
		expect(placed?.keys).toEqual([
			"covers/en/slug-x-512.webp",
			"covers/en/slug-x-768.webp",
			"covers/en/slug-x-1200.webp",
			"covers/en/slug-x-1400.jpg",
			"covers/en/slug-x-og.jpg",
		]);
		const firstD1 = events.findIndex((event) => event.startsWith("d1:"));
		const lastPut = events.map((e) => e.startsWith("put:public")).lastIndexOf(true);
		expect(lastPut).toBeLessThan(firstD1);
		expect(events.at(-1)).toBe("revalidate");
		expect(d1.executed[0].sql).toContain("UPDATE story_i18n SET cover_version = ?");
		expect(d1.executed[0].params?.slice(0, 3)).toEqual([
			1,
			"Hänsel und Gretel: two children on a forest path",
			"Test Approver",
		]);
		const after = JSON.parse((await io.state.read(`pipeline/${SLUG}/en/manifest.json`)) ?? "");
		expect(readApproval(after, null)?.publishedVersion).toBe(1);
	});

	it("a regenerated, unapproved candidate leaves the approved cover in place", async () => {
		const { io } = buildIo(tale);
		const manifest = await generated(io);
		const { manifest: approved } = await approveCover(io, manifest, {
			episode: null,
			approvedBy: "Test Approver",
			alt: null,
		});
		ocrQueue.push(["Hänsel und Gretel", "fabaluna.com"]);
		await runCover(io, approved, { episode: null, redo: true, dryRun: false });
		const withV2 = JSON.parse(
			(await io.state.read(`pipeline/${SLUG}/en/manifest.json`)) ?? "",
		) as Manifest;
		expect(readImageOutput(withV2, null)?.current).toBe(2);
		const placed = await placeCover(io, withV2, {
			episode: null,
			slug: "slug-x",
			chapterI18nId: null,
			lang: "en",
		});
		expect(placed?.version).toBe(1);
	});

	it("places nothing without an approval", async () => {
		const { io } = buildIo(tale);
		const manifest = await generated(io);
		expect(
			await placeCover(io, manifest, {
				episode: null,
				slug: "slug-x",
				chapterI18nId: null,
				lang: "en",
			}),
		).toBeNull();
	});
});

describe('upload guard (content-pipeline "Cover approval")', () => {
	it("refuses a cover without approval and an undocumented cover key", async () => {
		const { io } = buildIo(tale);
		const bytes = new Uint8Array([1]);
		await expect(
			uploadPublished(io, "covers/en/x-512.webp", bytes, "image/webp", { coverApproved: false }),
		).rejects.toThrow(/no cover approval/);
		await expect(
			uploadPublished(io, "covers/en/x.png", bytes, "image/png", { coverApproved: true }),
		).rejects.toThrow(/not a documented cover key/);
		await uploadPublished(io, "covers/en/x-512.webp", bytes, "image/webp", { coverApproved: true });
	});
});
