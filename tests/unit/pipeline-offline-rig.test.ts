import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type PipelineConfig, pipelineFileSchema, type ResolvedEnv } from "../../pipeline/config";
import type { D1Database, ObjectStore, PipelineIo } from "../../pipeline/context";
import type { Manifest } from "../../pipeline/io/manifest";
import { createManifest, readManifest, writeManifest } from "../../pipeline/io/manifest";
import type { StateStore } from "../../pipeline/io/store";
import type { ScribeResponse, SpeechProvider } from "../../pipeline/providers/elevenlabs";
import type { BookendsLookup } from "../../pipeline/steps/bookends";
import {
	type MasterOptions,
	parseLoudnormMeasurements,
	runMaster,
} from "../../pipeline/steps/master";
import { runQa } from "../../pipeline/steps/qa";
import { DEFAULT_VOICE_MODE, isSafeToRetry, runVoice } from "../../pipeline/steps/voice";

// ---------------------------------------------------------------------------
// The bookends contract (steps/bookends.ts) is mocked: the rig controls the
// approved intro/outro per test (add-audio-bookends).
// ---------------------------------------------------------------------------

const bookendsMock = vi.hoisted(() => {
	const approved = {
		intro: "Hello, little one. Tonight we hear about three pigs.",
		outro: "And that is the end of the story. Goodnight.",
		digest: "approval-digest-1",
		approvedBy: "Sim",
		approvedAt: "2026-12-02T00:00:00.000Z",
	};
	return {
		approved,
		lookup: null as null | (() => BookendsLookup),
	};
});
vi.mock("../../pipeline/steps/bookends", () => ({
	bookendsApprovalKey: (n: number) => `bookends:approval:ch${n}`,
	readApprovedBookends: async (): Promise<BookendsLookup> =>
		bookendsMock.lookup?.() ?? { ok: true, bookends: { ...bookendsMock.approved } },
}));

/** Is this TTS request a bookend (counted apart from the story calls)? */
function isBookendText(text: string): boolean {
	return text === bookendsMock.approved.intro || text === bookendsMock.approved.outro;
}

const DEFAULT_INTRO = bookendsMock.approved.intro;
const DEFAULT_OUTRO = bookendsMock.approved.outro;
const STORY_TRANSCRIPT =
	"The first pig built a house of straw. The wolf huffed and puffed, and the pig stayed safe.";
/** What Scribe hears from a clean master: intro + story + outro. */
const FULL_TRANSCRIPT = `${DEFAULT_INTRO} ${STORY_TRANSCRIPT} ${DEFAULT_OUTRO}`;

// ---------------------------------------------------------------------------
// The offline rig: fake TTS/STT providers, an in-memory object store, an
// in-memory D1 and the committed tone fixture. voice/master/qa therefore run
// in CI without network — only ffmpeg touches the real world (both GitHub
// runners and this repo's dev machines have it).
// ---------------------------------------------------------------------------

/**
 * The fake TTS output: the committed AUDIBLE tone fixture (a real 440 Hz
 * MP3, max −28.9 dB). The rig must not synthesize audio at test time — the
 * runner may not have ffmpeg — and the e2e fixture cannot stand in here:
 * tone-30s.mp3 is inaudible BY DESIGN (max −91 dB, so the autoplay e2e
 * never blasts audio) and a silent master cannot pass a real loudness gate.
 * Only the MASTER and QA loudness re-measures still require ffmpeg (CI
 * installs it explicitly — see .github/workflows/ci.yml).
 */
const AUDIBLE_TONE = join(
	import.meta.dirname,
	"..",
	"..",
	"e2e",
	"fixtures",
	"tone-audible-1s.mp3",
);

async function audibleTone(): Promise<Uint8Array> {
	const bytes = await readFile(AUDIBLE_TONE);
	return new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

/** Run ffmpeg (synthetic fixtures for the v6 loudness test). */
function ffmpeg(args: string[]): Promise<void> {
	return new Promise((resolve, reject) => {
		execFile("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], (error, _out, stderr) => {
			if (error) {
				reject(new Error(`ffmpeg failed: ${stderr || error.message}`));
			} else {
				resolve();
			}
		});
	});
}

function sha256(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function masterOpts(extra: Partial<MasterOptions> = {}): MasterOptions {
	return { chapterNumber: 1, ...extra };
}

function memoryStore(): StateStore & { files: Map<string, string> } {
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

function memoryObjects(): ObjectStore & {
	objects: Map<string, Uint8Array<ArrayBuffer>>;
	puts: string[];
} {
	const objects = new Map<string, Uint8Array<ArrayBuffer>>();
	const puts: string[] = [];
	return {
		objects,
		puts,
		put: async (key, body) => {
			puts.push(key);
			objects.set(key, typeof body === "string" ? new TextEncoder().encode(body) : body);
		},
		get: async (key) => {
			const body = objects.get(key);
			if (!body) {
				const error = new Error(`r2 object not found: ${key}`);
				error.name = "R2ObjectNotFound";
				throw error;
			}
			return body;
		},
		getText: async (key) => new TextDecoder().decode(await memoryGet(objects, key)),
		head: async (key) => {
			const body = objects.get(key);
			return body ? { bytes: body.length, contentType: "audio/mpeg" } : null;
		},
		delete: async (key) => {
			objects.delete(key);
		},
		listKeys: async (prefix) => [...objects.keys()].filter((key) => key.startsWith(prefix)).sort(),
	};
}

async function memoryGet(objects: Map<string, Uint8Array>, key: string): Promise<Uint8Array> {
	const body = objects.get(key);
	if (!body) {
		const error = new Error(`r2 object not found: ${key}`);
		error.name = "R2ObjectNotFound";
		throw error;
	}
	return body;
}

/** A fake D1: pattern-matched rows for the queries voice/master/qa issue. */
function fakeD1(
	rowsByPattern: Array<{ match: RegExp; rows: unknown[] }>,
): D1Database & { statements: string[] } {
	const statements: string[] = [];
	return {
		statements,
		rows: async (statement) => {
			const found = rowsByPattern.find((entry) => entry.match.test(statement.sql));
			return (found?.rows ?? []) as never[];
		},
		execute: async (input) => {
			const list = Array.isArray(input) ? input : [input];
			for (const statement of list) {
				statements.push(statement.sql);
			}
			return [];
		},
	};
}

function config(overrides: Partial<PipelineConfig> = {}): PipelineConfig {
	const parsed = pipelineFileSchema.parse({
		CLOUDFLARE_ACCOUNT_ID: "test-account",
		CLOUDFLARE_API_TOKEN: "test-token",
		R2_ACCESS_KEY_ID: "key",
		R2_SECRET_ACCESS_KEY: "secret",
		D1_DATABASE_ID_STAGING: "db-staging",
		D1_DATABASE_ID_PRODUCTION: "db-prod",
		R2_PUBLIC_BUCKET_STAGING: "public-staging",
		R2_PUBLIC_BUCKET_PRODUCTION: "public",
		R2_PRIVATE_BUCKET_STAGING: "private-staging",
		R2_PRIVATE_BUCKET_PRODUCTION: "private",
		REVALIDATE_TOKEN_STAGING: "token-staging",
		REVALIDATE_TOKEN_PRODUCTION: "token-prod",
		ELEVENLABS_API_KEY: "el-key",
		PIPELINE_COST_LIMIT_USD: 25,
	});
	const resolved: ResolvedEnv = {
		env: "staging",
		d1DatabaseId: parsed.D1_DATABASE_ID_STAGING,
		publicBucket: parsed.R2_PUBLIC_BUCKET_STAGING,
		privateBucket: parsed.R2_PRIVATE_BUCKET_STAGING,
		siteOrigin: parsed.SITE_ORIGIN_STAGING,
		revalidateToken: parsed.REVALIDATE_TOKEN_STAGING,
	};
	return { ...parsed, resolved, ...overrides };
}

/** The fake speech provider: returns the audible tone as every segment. */
function fakeSpeech(options: { transcript?: string; failFirst?: number } = {}): SpeechProvider & {
	ttsCalls: number;
	bookendCalls: number;
	transcribeCalls: number;
	transcribedBytes: number[];
} {
	const tonePromise = audibleTone();
	let failures = options.failFirst ?? 0;
	const provider = {
		ttsCalls: 0,
		bookendCalls: 0,
		transcribeCalls: 0,
		transcribedBytes: [] as number[],
		ttsLine: async (params: { text: string }) => {
			if (isBookendText(params.text)) {
				provider.bookendCalls += 1;
				return new Uint8Array(await tonePromise);
			}
			provider.ttsCalls += 1;
			if (failures > 0) {
				failures -= 1;
				// A retry-SAFE failure: the provider answered 503 before any body.
				throw Object.assign(new Error("transient provider failure"), { statusCode: 503 });
			}
			return new Uint8Array(await tonePromise);
		},
		dialogueChunk: async (params: { inputs: Array<{ text: string }> }) => {
			provider.ttsCalls += 1;
			return {
				audio: new Uint8Array(await tonePromise),
				requestId: `req-${provider.ttsCalls}-${params.inputs.length}`,
			};
		},
		transcribe: async (params: { file: Uint8Array }): Promise<ScribeResponse> => {
			provider.transcribeCalls += 1;
			provider.transcribedBytes.push(params.file.length);
			return {
				languageCode: "eng",
				languageProbability: 0.99,
				text: options.transcript ?? "",
				words: [],
			};
		},
		uploadDictionary: async () => ({ id: "dict-1", versionId: "v1" }),
	};
	return provider;
}

/** A two-line script + cast, persisted the way the script step leaves them. */
async function seedScriptState(io: {
	state: StateStore;
	privateStore: ObjectStore;
}): Promise<Manifest> {
	let manifest = createManifest({
		storySlug: "rig-story",
		lang: "en",
		originLang: "en",
		storyType: "tale",
		chapterNumbers: [1],
	});
	const script = {
		lines: [
			{
				speaker: "Narrator",
				tone: "warm",
				pause_after_ms: 400,
				text: "The first pig built a house of straw.",
			},
			{
				speaker: "Narrator",
				tone: "calm",
				pause_after_ms: 1200,
				text: "The wolf huffed and puffed, and the pig stayed safe.",
			},
		],
	};
	const retainedKey = "pipeline/rig-story/en/script.ch1.v2.json";
	await io.privateStore.put(
		retainedKey,
		JSON.stringify({ chapterNumber: 1, textVersion: 2, script }, null, "\t"),
		"application/json",
	);
	manifest = {
		...manifest,
		items: {
			...manifest.items,
			"script:ch1": {
				status: "done",
				inputHash: "script-hash",
				attempts: 0,
				costMicrosUsd: null,
				output: { lines: 2, textVersion: 2, retainedKey },
				error: null,
			},
		},
		steps: { ...manifest.steps, script: { doneAt: "2026-11-27T00:00:00.000Z", blocked: null } },
	};
	await writeManifest(io.state, manifest);
	return manifest;
}

function buildIo(
	overrides: Partial<PipelineIo> = {},
	castProviderVoiceId = "prov-narr",
): PipelineIo {
	const state = memoryStore();
	const privateStore = memoryObjects();
	return {
		config: config(),
		d1: fakeD1([
			{ match: /FROM story_i18n/, rows: [{ edited_by: "Sim" }] },
			{
				match: /script_json/,
				rows: [
					{
						script_json: JSON.stringify({
							lines: [
								{
									speaker: "Narrator",
									tone: "warm",
									pause_after_ms: 400,
									text: "The first pig built a house of straw.",
								},
								{
									speaker: "Narrator",
									tone: "calm",
									pause_after_ms: 1200,
									text: "The wolf huffed and puffed, and the pig stayed safe.",
								},
							],
						}),
					},
				],
			},
			{
				match: /story_cast/,
				rows: [
					{
						character: "Narrator",
						voice_id: "v-1",
						display_name: "Narrator",
						provider_voice_id: castProviderVoiceId,
						settings_json: null,
					},
				],
			},
			{ match: /FROM chapters/, rows: [{ id: "ch-1" }] },
			{
				match: /FROM stories/,
				rows: [
					{ id: "s-1", type: "tale", free_chapters: 1, status: "draft", source_collection: "seed" },
				],
			},
			{
				match: /about_md/,
				rows: [{ edited_by: "Sim", about_md: "about", slug: "rig-story", status: "draft" }],
			},
			{
				match: /similarity_flag/,
				rows: [{ number: 1, similarity_flag: 0, text_md: "text", chapter_i18n_id: "ci-1" }],
			},
			{ match: /story_restrictions/, rows: [] },
			{ match: /MAX\(version\)/, rows: [{ max_version: 0 }] },
			{ match: /story_collections/, rows: [] },
		]),
		privateStore,
		publicStore: memoryObjects(),
		state,
		elevenlabs: null,
		llm: null,
		...overrides,
	};
}

let io: PipelineIo;
let speech: ReturnType<typeof fakeSpeech>;

beforeEach(async () => {
	bookendsMock.lookup = null;
	bookendsMock.approved.intro = DEFAULT_INTRO;
	bookendsMock.approved.outro = DEFAULT_OUTRO;
	io = buildIo();
	speech = fakeSpeech();
	io.elevenlabs = speech;
	await seedScriptState(io);
});

async function state(slug = "rig-story", lang = "en"): Promise<Manifest> {
	const manifest = await readManifest(io.state, slug, lang);
	if (!manifest) {
		throw new Error(`rig state missing for ${slug} (${lang})`);
	}
	return manifest;
}

describe("voice (offline rig)", () => {
	it("generates every line with the retry policy and captures per-request cost", async () => {
		const manifest = await state();
		const result = await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		// Two story lines + the two bookends (add-audio-bookends).
		expect(result.generated).toBe(4);
		expect(speech.ttsCalls).toBe(2);
		expect(speech.bookendCalls).toBe(2);
		expect(result.bookends).toEqual({ intro: "generated", outro: "generated" });
		expect(result.costMicrosUsd).toBeGreaterThan(0);

		const updated = await state();
		expect(updated.items["voice:ch1:line:1"]?.status).toBe("done");
		expect(updated.items["voice:ch1:line:1"]?.costMicrosUsd).toBeGreaterThan(0);
		// Segments retained in the private bucket.
		expect(updated.items["voice:ch1:line:1"]?.output?.segmentKey).toContain(
			"segments/ch1/line-001.mp3",
		);
	});

	it("resumes: unchanged items skip, no cost, no provider calls (no silent regeneration)", async () => {
		const manifest = await state();
		await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		const afterFirst = await state();
		const costAfterFirst = afterFirst.costs.totalMicrosUsd;

		const result = await runVoice(io, afterFirst, {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(result.generated).toBe(0);
		expect(result.skipped).toBe(4); // 2 lines + 2 bookends
		expect(speech.ttsCalls).toBe(2); // unchanged: no new provider calls
		expect(speech.bookendCalls).toBe(2);
		const afterSecond = await state();
		expect(afterSecond.costs.totalMicrosUsd).toBe(costAfterFirst);
	});

	it("--redo regenerates exactly the requested line", async () => {
		const manifest = await state();
		await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		const afterFirst = await state();
		await runVoice(io, afterFirst, {
			chapterNumber: 1,
			mode: "line",
			redo: 2,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(speech.ttsCalls).toBe(3); // 2 + exactly one redo
		const afterRedo = await state();
		expect(afterRedo.steps.voice?.mode).toBe("line");
	});

	it("a line that fails 3 attempts is marked failed and the other lines are kept", async () => {
		io.elevenlabs = fakeSpeech({ failFirst: 99 }); // every call fails
		const manifest = await state();
		const result = await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(result.failed).toBe(2);
		expect((io.elevenlabs as ReturnType<typeof fakeSpeech>).ttsCalls).toBe(6); // 2 lines × 3
		const updated = await state();
		expect(updated.items["voice:ch1:line:1"]?.status).toBe("failed");
		expect(updated.items["voice:ch1:line:1"]?.attempts).toBe(3);
		expect(updated.steps.voice?.blocked).toContain("failed");
	});

	it("a failing line keeps its siblings: fixing the provider, a resume finishes the chapter", async () => {
		// First run: line 1 fails permanently, line 2 succeeds.
		let _failingCalls = 0;
		const tone = await audibleTone();
		io.elevenlabs = {
			...(speech as unknown as SpeechProvider),
			ttsLine: async (params) => {
				_failingCalls += 1;
				if (params.text.includes("first pig")) {
					throw new Error("down");
				}
				return tone;
			},
		} as SpeechProvider;
		const manifest = await state();
		await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		const afterFailure = await state();
		expect(afterFailure.items["voice:ch1:line:1"]?.status).toBe("failed");
		expect(afterFailure.items["voice:ch1:line:2"]?.status).toBe("done");

		// Provider recovers; resume regenerates ONLY the failed line.
		io.elevenlabs = speech;
		const callsBefore = speech.ttsCalls;
		const result = await runVoice(io, afterFailure, {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(result.generated).toBe(1);
		expect(speech.ttsCalls - callsBefore).toBe(1);
	});

	it("refuses the batch BEFORE any request when the estimate exceeds the cost limit", async () => {
		io = buildIo({ config: config({ PIPELINE_COST_LIMIT_USD: 0.000001 }) });
		io.elevenlabs = speech;
		await seedScriptState(io);
		const manifest = await state();
		await expect(
			runVoice(io, manifest, {
				chapterNumber: 1,
				mode: "line",
				redo: null,
				retry: { attempts: 3, delayMs: 1 },
			}),
		).rejects.toThrow(/exceeds the configured limit/);
		expect(speech.ttsCalls).toBe(0);
	});

	it("dialogue mode chunks the lines and chains previous_request_ids", async () => {
		const manifest = await state();
		const result = await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(result.generated).toBe(3); // two short lines fit one chunk (+ 2 bookends)
		expect(result.requestIds).toHaveLength(1);
		const updated = await state();
		expect(updated.items["voice:ch1:chunk:1"]?.output?.lineIndexes).toEqual([1, 2]);
		expect(updated.steps.voice?.mode).toBe("dialogue");
	});

	it("THE DEFAULT: a fitting script renders ONE chunk and records mode dialogue", async () => {
		// The default budget resolves from the rig config: ELEVENLABS_DIALOGUE_MODEL
		// is eleven_v4 → 100,000 chars → the two-line rig script is one request.
		expect(DEFAULT_VOICE_MODE).toBe("dialogue");
		const manifest = await state();
		const result = await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: DEFAULT_VOICE_MODE,
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(result.generated).toBe(3); // one chunk + 2 bookends
		expect(result.costMicrosUsd).toBeGreaterThan(0);
		const updated = await state();
		expect(updated.items["voice:ch1:chunk:1"]?.output?.lineIndexes).toEqual([1, 2]);
		expect(updated.steps.voice?.mode).toBe("dialogue");
		expect(updated.steps.voice?.doneAt).not.toBeNull();
	});

	it("an over-budget script splits into the fewest chunks and resumes per segment", async () => {
		// Explicit 60-char budget: line 1 (38 chars) + line 2 (53) = 91 > 60,
		// so greedy packing yields exactly two chunks. Chunk 2 (the wolf
		// line) fails on this first pass; chunk 1 is kept.
		io = buildIo({ config: config({ ELEVENLABS_DIALOGUE_CHUNK_CHARS: "60" }) });
		await seedScriptState(io);
		const tone = await audibleTone();
		io.elevenlabs = {
			...(speech as unknown as SpeechProvider),
			dialogueChunk: async (params: { inputs: Array<{ text: string }> }) => {
				if (params.inputs.some((input) => input.text.includes("wolf"))) {
					throw new Error("down");
				}
				return { audio: tone, requestId: "req-chunk1" };
			},
		} as SpeechProvider;
		const failed = await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(failed.failed).toBe(1);
		expect(failed.generated).toBe(3); // chunk 1 + 2 bookends
		const afterFailure = await state();
		expect(afterFailure.items["voice:ch1:chunk:1"]?.status).toBe("done");
		expect(afterFailure.items["voice:ch1:chunk:1"]?.output?.lineIndexes).toEqual([1]);
		expect(afterFailure.items["voice:ch1:chunk:2"]?.status).toBe("failed");
		expect(afterFailure.steps.voice?.blocked).toContain("failed");

		// Provider recovers: the resume re-renders ONLY chunk 2 (the failed
		// segment) — per-segment resumability.
		io.elevenlabs = speech;
		const recovered = await runVoice(io, afterFailure, {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(recovered.generated).toBe(1);
		expect(speech.ttsCalls).toBe(1); // only chunk 2
		const recovered1 = await state();
		expect(recovered1.items["voice:ch1:chunk:2"]?.output?.lineIndexes).toEqual([2]);
		expect(recovered1.steps.voice?.mode).toBe("dialogue");

		// Fully done now: a further resume skips everything.
		const resume = await runVoice(io, recovered1, {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(resume.generated).toBe(0);
		expect(resume.skipped).toBe(4); // 2 chunks + 2 bookends
		expect(speech.ttsCalls).toBe(1);
	});

	it("a dialogue budget change re-renders instead of silently skipping", async () => {
		const manifest = await state();
		await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(speech.ttsCalls).toBe(1); // one chunk at the derived 100k budget

		// Shrink the budget: the re-chunked plan hashes differ → both chunks
		// re-render (the hash covers the resolved budget).
		io = buildIo({ config: config({ ELEVENLABS_DIALOGUE_CHUNK_CHARS: "60" }) });
		io.elevenlabs = speech;
		await seedScriptState(io);
		const result = await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(result.generated).toBe(4); // 2 chunks + the fresh state's 2 bookends
		expect(speech.ttsCalls).toBe(3);
	});

	it("a cast voice swap re-renders instead of silently skipping", async () => {
		// First render under the rig's default cast voice.
		await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(speech.ttsCalls).toBe(1);

		// Swap the Narrator's provider voice (same script, same speaker
		// name) — the chunk hash covers the RESOLVED voice id, so a plain
		// re-run re-renders. The 2026-11-30 bug: the hash skipped the voice
		// id, so a swap kept the previous voice's audio unless --redo all
		// was remembered.
		io = buildIo({}, "prov-narr-2");
		io.elevenlabs = speech;
		await seedScriptState(io);
		const result = await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(result.generated).toBe(3); // the chunk + the bookends (narrator voice changed)
		expect(speech.ttsCalls).toBe(2);
	});

	it("a dialogue-mode per-line redo number fails loudly (no silent no-op)", async () => {
		const manifest = await state();
		await expect(
			runVoice(io, manifest, {
				chapterNumber: 1,
				mode: "dialogue",
				redo: 2,
				retry: { attempts: 3, delayMs: 1 },
			}),
		).rejects.toThrow(/--mode line/);
		expect(speech.ttsCalls).toBe(0);
	});

	it("explicit dialogue redo (--redo all) re-rolls exactly the episode's segment(s)", async () => {
		const manifest = await state();
		await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		const after = await state();
		const result = await runVoice(io, after, {
			chapterNumber: 1,
			mode: "dialogue",
			redo: "all",
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(result.generated).toBe(3); // "all" re-rolls the bookends too
		expect(speech.ttsCalls).toBe(2);
		expect(speech.bookendCalls).toBe(4);
	});

	it("refuses a dialogue batch BEFORE any request when the estimate exceeds the cost limit", async () => {
		io = buildIo({ config: config({ PIPELINE_COST_LIMIT_USD: 0.000001 }) });
		io.elevenlabs = speech;
		await seedScriptState(io);
		const manifest = await state();
		await expect(
			runVoice(io, manifest, {
				chapterNumber: 1,
				mode: "dialogue",
				redo: null,
				retry: { attempts: 3, delayMs: 1 },
			}),
		).rejects.toThrow(/exceeds the configured limit/);
		expect(speech.ttsCalls).toBe(0);
	});
});

describe("voice bookends (add-audio-bookends)", () => {
	it("refuses with the lookup's reason BEFORE any request when the bookends are not approved", async () => {
		bookendsMock.lookup = () => ({
			ok: false,
			reason:
				"chapter 1: intro/outro not approved — run `pnpm pipeline bookends rig-story --lang en`",
		});
		await expect(
			runVoice(io, await state(), {
				chapterNumber: 1,
				mode: "dialogue",
				redo: null,
				retry: { attempts: 3, delayMs: 1 },
			}),
		).rejects.toThrow(/intro\/outro not approved — run `pnpm pipeline bookends/);
		expect(speech.ttsCalls).toBe(0);
		expect(speech.bookendCalls).toBe(0);
	});

	it("voices the bookends with the narrator's cast voice, keyed by content digest", async () => {
		const calls: Array<{ voiceId: string; text: string; modelId?: string }> = [];
		const tone = await audibleTone();
		io.elevenlabs = {
			...(speech as unknown as SpeechProvider),
			ttsLine: async (params) => {
				calls.push(params);
				return new Uint8Array(tone);
			},
		} as SpeechProvider;
		await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(calls.map((call) => call.text)).toEqual([DEFAULT_INTRO, DEFAULT_OUTRO]);
		expect(calls.every((call) => call.voiceId === "prov-narr")).toBe(true);
		const updated = await state();
		const intro = updated.items["voice:ch1:bookend:intro"];
		expect(intro?.status).toBe("done");
		expect(intro?.costMicrosUsd).toBeGreaterThan(0);
		expect(String(intro?.output?.segmentKey)).toMatch(
			/^pipeline\/rig-story\/en\/segments\/ch1\/intro\.[0-9a-f]{16}\.mp3$/,
		);
		expect(intro?.output?.textSha256).toBe(sha256(new TextEncoder().encode(DEFAULT_INTRO)));
		expect(updated.steps.voice?.doneAt).not.toBeNull();
	});

	it("an edited, re-approved intro re-renders ONLY the intro — story segments are reused", async () => {
		await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		const before = await state();
		const oldIntroKey = String(before.items["voice:ch1:bookend:intro"]?.output?.segmentKey);
		const chunkHash = before.items["voice:ch1:chunk:1"]?.inputHash;

		bookendsMock.approved.intro = "Welcome back, sleepy one. Here are three little pigs.";
		const run = await runVoice(io, before, {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(run.generated).toBe(1);
		expect(run.bookends).toEqual({ intro: "generated", outro: "skipped" });
		expect(speech.ttsCalls).toBe(1); // the story chunk rendered once, never again
		const after = await state();
		expect(after.items["voice:ch1:chunk:1"]?.inputHash).toBe(chunkHash);
		const newIntroKey = String(after.items["voice:ch1:bookend:intro"]?.output?.segmentKey);
		expect(newIntroKey).not.toBe(oldIntroKey);
		// The previous take stays retained under its own digest key.
		expect(await io.privateStore.head(oldIntroKey)).not.toBeNull();
	});

	it("--redo-bookend outro re-rolls just the outro", async () => {
		await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		const run = await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			redoBookends: ["outro"],
			retry: { attempts: 3, delayMs: 1 },
		});
		expect(run.generated).toBe(1);
		expect(run.bookends).toEqual({ intro: "skipped", outro: "generated" });
		expect(speech.ttsCalls).toBe(2);
		expect(speech.bookendCalls).toBe(3);
	});
});

describe("voice hardening (offline rig)", () => {
	let rescueDir: string;
	beforeEach(async () => {
		rescueDir = await mkdtemp(join(tmpdir(), "fabaluna-rescue-"));
	});
	afterEach(async () => {
		await rm(rescueDir, { recursive: true, force: true });
	});

	it("classifies only unbilled failures as retry-safe", () => {
		expect(isSafeToRetry(Object.assign(new Error("x"), { statusCode: 429 }))).toBe(true);
		expect(isSafeToRetry(Object.assign(new Error("x"), { statusCode: 502 }))).toBe(true);
		expect(isSafeToRetry(Object.assign(new Error("x"), { statusCode: 400 }))).toBe(false);
		const timeout = new Error("timed out");
		timeout.name = "ElevenLabsTimeoutError";
		expect(isSafeToRetry(timeout)).toBe(false);
		const refused = new Error("fetch failed", {
			cause: Object.assign(new Error("connect"), { code: "ECONNREFUSED" }),
		});
		expect(isSafeToRetry(new Error("sdk", { cause: refused }))).toBe(true);
		const reset = new Error("fetch failed", {
			cause: Object.assign(new Error("reset"), { code: "ECONNRESET" }),
		});
		expect(isSafeToRetry(reset)).toBe(false);
		expect(isSafeToRetry(new Error("stream broke mid-body"))).toBe(false);
	});

	it("an unsafe provider failure is NOT retried (no double billing)", async () => {
		io.elevenlabs = {
			...(speech as unknown as SpeechProvider),
			ttsLine: async () => {
				speech.ttsCalls += 1;
				throw new Error("stream broke mid-body");
			},
		} as SpeechProvider;
		const result = await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
			rescueDir,
		});
		expect(result.failed).toBe(4); // 2 lines + 2 bookends
		expect(speech.ttsCalls).toBe(4); // one attempt per line / bookend
		expect((await state()).items["voice:ch1:line:1"]?.error).toMatch(/not retried/);
	});

	it("persists the manifest after every generated item", async () => {
		const tone = await audibleTone();
		let seenLine1Done = false;
		io.elevenlabs = {
			...(speech as unknown as SpeechProvider),
			ttsLine: async (params) => {
				if (params.text.includes("wolf")) {
					seenLine1Done = (await state()).items["voice:ch1:line:1"]?.status === "done";
				}
				return new Uint8Array(tone);
			},
		} as SpeechProvider;
		await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
			rescueDir,
		});
		expect(seenLine1Done).toBe(true);
	});

	it("a failed store put keeps the paid audio and the next run uploads it without regenerating", async () => {
		const realPut = io.privateStore.put;
		let failPuts = true;
		(io.privateStore as { put: ObjectStore["put"] }).put = async (key, body, type) => {
			if (failPuts && key.includes("/segments/")) {
				throw new Error("R2 503");
			}
			return realPut(key, body, type);
		};
		const first = await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 2, delayMs: 1 },
			rescueDir,
		});
		expect(first.failed).toBe(3); // the chunk + both bookends (all segment puts fail)
		expect(speech.ttsCalls).toBe(1);
		const afterFailure = await state();
		const item = afterFailure.items["voice:ch1:chunk:1"];
		expect(item?.status).toBe("failed");
		expect(item?.costMicrosUsd).toBeGreaterThan(0); // the spend is recorded
		const rescuePath = String(item?.output?.rescuePath);
		expect(existsSync(rescuePath)).toBe(true);

		failPuts = false;
		const second = await runVoice(io, afterFailure, {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 2, delayMs: 1 },
			rescueDir,
		});
		expect(second.recovered).toBe(3);
		expect(second.generated).toBe(0);
		expect(speech.ttsCalls).toBe(1); // no new paid request
		expect(speech.bookendCalls).toBe(2);
		const recovered = await state();
		expect(recovered.items["voice:ch1:chunk:1"]?.status).toBe("done");
		expect(recovered.costs.totalMicrosUsd).toBe(afterFailure.costs.totalMicrosUsd);
		expect(existsSync(rescuePath)).toBe(false);
	});

	it("line mode refuses a done line whose inputs changed unless --redo is passed", async () => {
		await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
			rescueDir,
		});
		const voiced = await state();
		// A model change makes both finished lines stale.
		const changed = buildIo({
			config: config({ ELEVENLABS_MODEL: "another-model" }),
			state: io.state,
			privateStore: io.privateStore,
		});
		changed.elevenlabs = speech;
		await expect(
			runVoice(changed, voiced, {
				chapterNumber: 1,
				mode: "line",
				redo: null,
				retry: { attempts: 3, delayMs: 1 },
				rescueDir,
			}),
		).rejects.toThrow(/line\(s\) 1, 2 .*different inputs/);
		expect(speech.ttsCalls).toBe(2);
		const redone = await runVoice(changed, voiced, {
			chapterNumber: 1,
			mode: "line",
			redo: "all",
			retry: { attempts: 3, delayMs: 1 },
			rescueDir,
		});
		expect(redone.generated).toBe(4); // the model also rides the bookend hash
		expect((await state()).items["voice:ch1:line:1"]?.output?.model).toBe("another-model");
	});
});

describe("master (offline rig, real ffmpeg)", { timeout: 60_000 }, () => {
	it("concatenates with pauses, encodes 96k mono MP3 and records the measurement + timings", async () => {
		const manifest = await state();
		await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		const voiced = await state();

		const result = await runMaster(io, voiced, masterOpts());
		expect(result.durationS).toBeGreaterThan(0);
		expect(Number.isFinite(result.lufs)).toBe(true);
		expect(result.bytes).toBeGreaterThan(0);
		// Chain v6 timings: intro, two lines, outro — monotonic, the story
		// lines shifted by the intro and its pause.
		expect(result.timings.map((timing) => timing.kind)).toEqual(["intro", "line", "line", "outro"]);
		expect(result.timings.map((timing) => timing.line)).toEqual([null, 1, 2, null]);
		expect(result.timings[1].startS).toBeCloseTo(result.timings[0].endS + 0.8, 2);
		expect(result.timings[2].startS).toBeGreaterThanOrEqual(result.timings[1].startS);
		// The outro follows the last line after at least the 1 s outro pause
		// (the line's own 1.2 s pause wins here).
		expect(result.timings[3].startS).toBeCloseTo(result.timings[2].endS + 1.2, 2);
		// The timings sum ffprobe's per-segment MP3 durations (~45 ms of encoder
		// padding each, a pre-existing drift), so the outro's end runs long.
		expect(Math.abs(result.timings[3].endS - result.durationS)).toBeLessThan(0.3);
		expect(result.chainVersion).toBe(6);
		expect(result.masterKey).toContain("master/ch1.mp3");
		const mastered = await io.privateStore.get(result.masterKey);
		expect(mastered.length).toBe(result.bytes);
		// An MP3 output: an ID3 tag ("I") or a frame sync (0xFFEx) opens it.
		const isMp3 =
			mastered[0] === 0x49 || // "ID3"
			(mastered[0] === 0xff && (mastered[1] & 0xe0) === 0xe0);
		expect(isMp3).toBe(true);

		// Re-running with the same segments skips the re-encode (idempotent).
		const secondRun = await runMaster(io, await state(), masterOpts());
		expect(secondRun.masterKey).toBe(result.masterKey);
	});

	it("re-encodes when a segment's content changes under the same key (the --redo flow)", async () => {
		const manifest = await state();
		await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		const voiced = await state();
		const first = await runMaster(io, voiced, masterOpts());
		const firstHash = (await state()).items["master:ch1"]?.inputHash;
		const firstMaster = await io.privateStore.get(first.masterKey);

		// --redo overwrites the SAME segment key with a fresh performance; the
		// plan hash is content-aware, so this must NOT collide with the cache.
		const segmentKey = "pipeline/rig-story/en/segments/ch1/line-001.mp3";
		const bytes = await io.privateStore.get(segmentKey);
		const tweaked = Uint8Array.from(bytes);
		tweaked[Math.floor(tweaked.length * 0.75)] ^= 0x7f;
		await io.privateStore.put(segmentKey, tweaked, "audio/mpeg");

		const second = await runMaster(io, await state(), masterOpts());
		const updated = await state();
		expect(updated.items["master:ch1"]?.inputHash).not.toBe(firstHash);
		// The mastered object reflects the new take, not the cached one.
		const reMastered = await io.privateStore.get(second.masterKey);
		expect(Buffer.from(reMastered).equals(Buffer.from(firstMaster))).toBe(false);
	});
});

describe("master chain v6: intro + story + outro (synthetic tones)", { timeout: 60_000 }, () => {
	/** A synthetic "speech" segment: a modulated sine, mp3-encoded. */
	async function sineSegment(seconds: number, frequency: number): Promise<Uint8Array> {
		const dir = await mkdtemp(join(tmpdir(), "fabaluna-sine-"));
		try {
			const file = join(dir, "seg.mp3");
			await ffmpeg([
				"-y",
				"-f",
				"lavfi",
				"-i",
				`sine=frequency=${frequency}:duration=${seconds}`,
				"-af",
				"volume=-12dB,tremolo=f=3:d=0.6",
				"-ac",
				"1",
				"-ar",
				"44100",
				"-c:a",
				"libmp3lame",
				"-b:a",
				"128k",
				file,
			]);
			return new Uint8Array(await readFile(file));
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}

	/** Integrated loudness / true peak of an MP3 (independent of master). */
	async function measure(bytes: Uint8Array): Promise<{ lufs: number; truePeak: number }> {
		const dir = await mkdtemp(join(tmpdir(), "fabaluna-measure-"));
		try {
			const file = join(dir, "m.mp3");
			await writeFile(file, bytes);
			const stderr = await new Promise<string>((resolve, reject) => {
				execFile(
					"ffmpeg",
					[
						"-hide_banner",
						"-i",
						file,
						"-af",
						"loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
						"-f",
						"null",
						"-",
					],
					(error, _out, err) => (error ? reject(error) : resolve(err)),
				);
			});
			// The JSON block, not "everything after the last {": newer ffmpeg
			// builds print more lines after it (CI's did).
			const measured = parseLoudnormMeasurements(stderr);
			return { lufs: measured.inputI, truePeak: measured.inputTp };
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}

	it("the whole episode at −16 ±1 LUFS, TP ≤ −1.5, ending in the 3 s fade", async () => {
		const intro = await sineSegment(4, 330);
		const line = await sineSegment(6, 440);
		const outro = await sineSegment(4, 392);
		io.elevenlabs = {
			...(speech as unknown as SpeechProvider),
			ttsLine: async (params) => {
				if (params.text === DEFAULT_INTRO) {
					return new Uint8Array(intro);
				}
				if (params.text === DEFAULT_OUTRO) {
					return new Uint8Array(outro);
				}
				return new Uint8Array(line);
			},
		} as SpeechProvider;
		await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		const result = await runMaster(io, await state(), masterOpts());

		// 4 + 0.8 + 6 + 0.4 + 6 + 1.2 + 4 ≈ 22.4 s of speech; the file is
		// speech only (no music) and ends on the outro's tail fade.
		expect(result.durationS).toBeGreaterThan(22);
		expect(result.durationS).toBeLessThan(23);
		expect(result.timings.map((timing) => timing.kind)).toEqual(["intro", "line", "line", "outro"]);
		// The timings sum ffprobe's per-segment MP3 durations (~45 ms of
		// encoder padding each), so the outro's recorded end runs slightly long.
		expect(Math.abs(result.timings[3].endS - result.durationS)).toBeLessThan(0.3);

		// The master's own encoded measurements…
		expect(Math.abs(result.lufs - -16)).toBeLessThanOrEqual(1);
		expect(result.truePeakDbtp).toBeLessThanOrEqual(-1.5);
		// …and re-measured independently from the stored bytes.
		const mastered = await measure(await io.privateStore.get(result.masterKey));
		expect(Math.abs(mastered.lufs - -16)).toBeLessThanOrEqual(1);
		expect(mastered.truePeak).toBeLessThanOrEqual(-1.5);
	});

	it("refuses without approved bookends, naming the bookends command", async () => {
		await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		bookendsMock.lookup = () => ({
			ok: false,
			reason:
				"chapter 1: intro/outro not approved — run `pnpm pipeline bookends rig-story --lang en`",
		});
		await expect(runMaster(io, await state(), masterOpts())).rejects.toThrow(
			/pnpm pipeline bookends rig-story/,
		);
	});

	it("refuses bookend audio voiced from an older approval", async () => {
		await runVoice(io, await state(), {
			chapterNumber: 1,
			mode: "dialogue",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		bookendsMock.approved.outro = "Sleep tight, little one. Goodnight.";
		await expect(runMaster(io, await state(), masterOpts())).rejects.toThrow(
			/outro audio is from an older approval — run `pnpm pipeline voice/,
		);
	});
});

describe("qa (offline rig)", { timeout: 60_000 }, () => {
	async function voicedManifest(): Promise<Manifest> {
		const manifest = await state();
		await runVoice(io, manifest, {
			chapterNumber: 1,
			mode: "line",
			redo: null,
			retry: { attempts: 3, delayMs: 1 },
		});
		const voiced = await state();
		await runMaster(io, voiced, masterOpts());
		return await state();
	}

	it("a transcript matching the script passes and records the final measurement", async () => {
		io.elevenlabs = fakeSpeech({
			transcript: FULL_TRANSCRIPT,
		});
		const manifest = await voicedManifest();
		const result = await runQa(io, manifest, { chapterNumber: 1 });
		expect(result.failures).toEqual([]);
		expect(result.passed).toBe(true);
		expect(result.werRate).toBe(0);
		expect(result.measuredLufs).not.toBeNull();
		expect(result.costMicrosUsd).toBeGreaterThan(0);
		const updated = await state();
		expect(updated.items["qa:ch1"]?.status).toBe("done");
		// The verdict is bound to the bytes QA heard (the master digest).
		const digest = createHash("sha256")
			.update(await io.privateStore.get(String(updated.items["master:ch1"]?.output?.masterKey)))
			.digest("hex");
		expect(updated.items["master:ch1"]?.output?.masterDigest).toBe(digest);
		expect(updated.items["qa:ch1"]?.output?.masterDigest).toBe(digest);
		expect(updated.items["qa:ch1"]?.inputHash).toBe(digest);
	});

	it("a re-master clears the chapter's QA verdict", async () => {
		io.elevenlabs = fakeSpeech({
			transcript: FULL_TRANSCRIPT,
		});
		const manifest = await voicedManifest();
		await runQa(io, manifest, { chapterNumber: 1 });
		expect((await state()).items["qa:ch1"]?.status).toBe("done");

		const segmentKey = "pipeline/rig-story/en/segments/ch1/line-001.mp3";
		const tweaked = Uint8Array.from(await io.privateStore.get(segmentKey));
		tweaked[Math.floor(tweaked.length * 0.75)] ^= 0x7f;
		await io.privateStore.put(segmentKey, tweaked, "audio/mpeg");
		await runMaster(io, await state(), masterOpts());
		const remastered = await state();
		expect(remastered.items["qa:ch1"]).toBeUndefined();
		expect(remastered.steps.qa?.doneAt ?? null).toBeNull();
	});

	it("refuses to QA a stored master that differs from the master record", async () => {
		const manifest = await voicedManifest();
		const masterKey = String(manifest.items["master:ch1"]?.output?.masterKey);
		await io.privateStore.put(masterKey, new Uint8Array([1, 2, 3]), "audio/mpeg");
		await expect(runQa(io, manifest, { chapterNumber: 1 })).rejects.toThrow(/digest mismatch/);
	});

	it("a garbled transcript fails with the word error rate named", async () => {
		io.elevenlabs = fakeSpeech({
			transcript: "Something entirely different happened here today instead.",
		});
		const manifest = await voicedManifest();
		const result = await runQa(io, manifest, { chapterNumber: 1 });
		expect(result.passed).toBe(false);
		expect(result.failures.some((failure) => failure.kind === "wer")).toBe(true);
		const updated = await state();
		expect(updated.items["qa:ch1"]?.status).toBe("failed");
		expect(updated.steps.qa?.blocked).toContain("tolerance");
	});

	it("a skipped sentence fails and names the offending line for regeneration", async () => {
		// Sentence 1 missing from the transcript (it comes from line 1).
		io.elevenlabs = fakeSpeech({
			transcript: `${DEFAULT_INTRO} The wolf huffed and puffed, and the pig stayed safe. ${DEFAULT_OUTRO}`,
		});
		const manifest = await voicedManifest();
		const result = await runQa(io, manifest, { chapterNumber: 1 });
		const missing = result.failures.find((failure) => failure.kind === "missing-sentences");
		expect(missing).toBeDefined();
		expect(missing?.lines).toEqual([1]);
		expect(missing?.bookends).toBeUndefined();
	});

	it("a misread intro fails and names `bookend:intro` for regeneration", async () => {
		io.elevenlabs = fakeSpeech({
			transcript: `${STORY_TRANSCRIPT} ${DEFAULT_OUTRO}`,
		});
		const manifest = await voicedManifest();
		const result = await runQa(io, manifest, { chapterNumber: 1 });
		expect(result.passed).toBe(false);
		const missing = result.failures.find((failure) => failure.kind === "missing-sentences");
		expect(missing?.bookends).toEqual(["intro"]);
		expect(missing?.lines).toEqual([]);
		expect(missing?.detail).toContain("bookend:intro");
	});

	it("refuses when the bookend approval changed since the master", async () => {
		const manifest = await voicedManifest();
		bookendsMock.approved.intro = "A brand new welcome for tonight.";
		await expect(runQa(io, manifest, { chapterNumber: 1 })).rejects.toThrow(
			/approval changed since the master/,
		);
	});

	it("refuses a legacy master without recorded bookends", async () => {
		const manifest = await voicedManifest();
		const legacy = structuredClone(manifest);
		const output = { ...legacy.items["master:ch1"]?.output };
		delete output.bookends;
		legacy.items["master:ch1"] = { ...legacy.items["master:ch1"], output } as never;
		await expect(runQa(io, legacy, { chapterNumber: 1 })).rejects.toThrow(/predates the bookends/);
	});
});
