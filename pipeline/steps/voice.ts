// The `voice` step (tasks 3.1 + 3.2, add-dialogue-voice-default):
//
// Dialogue mode (THE DEFAULT since add-dialogue-voice-default — the owner's
// 2026-11-30 listen verdict): the episode is ONE continuous Text-to-Dialogue
// performance when the script fits the resolved per-request budget
// (dialogueChunkChars: eleven_v4 → 100k chars; other models → the legacy
// 2000). An over-budget script splits into the fewest sequential chunks,
// each conditioning on the last ≤ 3 request ids for prosodic continuity.
//
// `--mode line` (the repair mode): ONE TTS request per line, §7.7's retry
// policy (3 attempts, 2 s apart), each segment kept so a single line can be
// redone and the episode re-merged — the cheap escape hatch when QA names a
// single offending line.
//
// Both modes share the retry/resume/cost machinery and record their
// completed mode in the manifest's voice step state (master reads it).
//
// Bookends (add-audio-bookends design decision 1): every episode also gets
// two single-voice items, `voice:chN:bookend:intro` and `…:outro` — the
// APPROVED intro/outro text (steps/bookends.ts) voiced with the narrator's
// cast voice and settings in the line-mode request shape, retained under a
// content-digest key (`segments/chN/intro.<digest>.mp3`). They sit OUTSIDE
// the story script, so adding or editing them never touches a story
// line/chunk item: only the changed bookend re-renders (its hash covers the
// approved text, voice, settings, model and dictionary). Voice refuses
// before any request when the chapter's bookends are not approved.
//
// Rules the tests pin:
// - resumable: items whose input hash is unchanged are skipped;
// - no silent regeneration: audio is NEVER regenerated for a done item —
//   only `--redo all|<line>` re-runs it (non-deterministic speech);
// - cost: the batch estimate is checked against PIPELINE_COST_LIMIT_USD
//   BEFORE any request; each request's cost lands in the manifest.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { checkBatchLimit, limitRefusalMessage } from "../../src/lib/pipeline/cost";
import { priceRequest } from "../../src/lib/pipeline/pricing";
import { parseSpeakerScript, type SpeakerScript } from "../../src/lib/pipeline/script";
import { costLimitMicros, dialogueChunkChars } from "../config";
import type { PipelineIo } from "../context";
import { getElevenlabs } from "../context";
import {
	getItem,
	inputHash,
	type Manifest,
	setStepState,
	upsertItem,
	writeManifest,
} from "../io/manifest";
import type { DialogueInput, SpeechProvider } from "../providers/elevenlabs";
import {
	DIALOGUE_MAX_PREVIOUS_REQUEST_IDS,
	DIALOGUE_MAX_VOICES,
	RETRY_DELAY_MS,
	TTS_ATTEMPTS,
} from "../providers/elevenlabs";
import { readApprovedBookends } from "./bookends";
import { loadCast, requireEnglishEditor, type ScriptCastMember } from "./script";

const scriptRowSchema = z.object({ script_json: z.string().nullish() });

export type VoiceMode = "line" | "dialogue";

/** The default voice mode (add-dialogue-voice-default decision 1): the
 * continuous dialogue performance; `--mode line` opts into per-line repair. */
export const DEFAULT_VOICE_MODE: VoiceMode = "dialogue";

/** The two spoken bookends of an episode. */
export type BookendKind = "intro" | "outro";
export const BOOKEND_KINDS: readonly BookendKind[] = ["intro", "outro"];

/** The cast character whose voice speaks the bookends. */
export const NARRATOR_CHARACTER = "Narrator";

/** The manifest item of a chapter's bookend audio. */
export function bookendVoiceItemKey(chapterNumber: number, kind: BookendKind): string {
	return `voice:ch${chapterNumber}:bookend:${kind}`;
}

/**
 * sha256 (hex) of one bookend's text exactly as voiced — recorded on the
 * voice item so master can prove the audio speaks the CURRENT approval.
 */
export function bookendTextDigest(text: string): string {
	return createHash("sha256").update(text, "utf8").digest("hex");
}

export type VoiceOptions = {
	chapterNumber: number;
	mode: VoiceMode;
	/** null → resume (skip done items); a line number → redo just that line; "all" → redo everything (bookends included). */
	redo: number | "all" | null;
	/** Re-roll one or both bookends only (a QA miss attributed to `bookend:intro|outro`). */
	redoBookends?: ReadonlyArray<BookendKind>;
	retry?: { attempts: number; delayMs: number };
	/** Where paid audio is kept when its upload fails (tests override). */
	rescueDir?: string;
};

/** One script line grouped into a dialogue request. */
export type DialogueChunkItem = {
	index: number;
	speaker: string;
	text: string;
	voiceId: string;
};
export type DialogueChunk = DialogueChunkItem[];

/** The audio generation gate (content-pipeline ordered steps). */
async function requireAudioAllowed(io: PipelineIo, manifest: Manifest): Promise<void> {
	await requireEnglishEditor(io, manifest);
}

export async function loadScript(
	io: PipelineIo,
	manifest: Manifest,
	chapterNumber: number,
): Promise<SpeakerScript> {
	const [row] = await io.d1.rows(
		{
			sql: `SELECT ci.script_json AS script_json
				FROM chapters c JOIN chapter_i18n ci ON ci.chapter_id = c.id AND ci.lang = ?
				WHERE c.story_id = ? AND c.number = ?`,
			params: [manifest.lang, manifest.storyId, chapterNumber],
		},
		scriptRowSchema,
	);
	if (!row?.script_json) {
		throw new Error(
			`chapter ${chapterNumber} has no script — run \`pnpm pipeline script ${manifest.storySlug} --lang ${manifest.lang} --chapter ${chapterNumber} --apply\` first`,
		);
	}
	return parseSpeakerScript(JSON.parse(row.script_json));
}

/** The language's pronunciation dictionary locator, when uploaded. */
async function loadDictionaryLocator(
	io: PipelineIo,
	manifest: Manifest,
): Promise<Array<{ pronunciationDictionaryId: string; versionId: string }>> {
	const contents = await io.state
		.read(`pipeline/dictionaries/${manifest.lang}.json`)
		.catch(() => null);
	if (!contents) {
		return [];
	}
	const parsed = z
		.object({ pronunciationDictionaryId: z.string(), versionId: z.string() })
		.safeParse(JSON.parse(contents));
	return parsed.success ? [parsed.data] : [];
}

/** Connection-level error codes: the request never reached the provider. */
const PRE_CONNECT_CODES = new Set([
	"ECONNREFUSED",
	"ENOTFOUND",
	"EAI_AGAIN",
	"ENETUNREACH",
	"EHOSTUNREACH",
	"UND_ERR_CONNECT_TIMEOUT",
]);

/**
 * Is a provider failure SAFE to retry — i.e. known not to have produced a
 * billed generation? TTS/dialogue requests carry no idempotency key (the
 * SDK's text-to-speech and text-to-dialogue requests expose none), so a
 * retry after an accepted request pays twice. Safe:
 * - an HTTP 429 or 5xx status (the SDK raises these before any body);
 * - a connection that never opened (DNS failure, refused, unreachable).
 * NOT safe: timeouts (the request may have been accepted and be rendering),
 * a broken body stream, a 4xx, anything unrecognised.
 */
export function isSafeToRetry(error: unknown): boolean {
	if (typeof error !== "object" || error === null) {
		return false;
	}
	const named = error as { name?: string; statusCode?: unknown; cause?: unknown; code?: unknown };
	if (named.name === "ElevenLabsTimeoutError") {
		return false;
	}
	if (typeof named.statusCode === "number") {
		return named.statusCode === 429 || named.statusCode >= 500;
	}
	// Walk the cause chain for a pre-connect network code (the SDK wraps the
	// fetch TypeError, which wraps the socket error).
	let current: unknown = error;
	for (let depth = 0; depth < 4 && typeof current === "object" && current !== null; depth++) {
		const code = (current as { code?: unknown }).code;
		if (typeof code === "string" && PRE_CONNECT_CODES.has(code)) {
			return true;
		}
		current = (current as { cause?: unknown }).cause;
	}
	return false;
}

/**
 * §7.7's retry policy, injectable for tests. Only errors `isRetryable`
 * accepts are retried (default: provider failures known not to be billed);
 * anything else fails at once with its attempt count.
 */
export async function withRetry<T>(
	fn: () => Promise<T>,
	options: { attempts: number; delayMs: number },
	label: string,
	isRetryable: (error: unknown) => boolean = isSafeToRetry,
): Promise<T> {
	let lastError: unknown;
	for (let attempt = 1; attempt <= options.attempts; attempt++) {
		try {
			return await fn();
		} catch (error) {
			lastError = error;
			if (!isRetryable(error)) {
				throw new Error(
					`${label} failed on attempt ${attempt} (not retried — the request may have been billed): ${String(error)}`,
				);
			}
			if (attempt < options.attempts) {
				await new Promise((resolve) => setTimeout(resolve, options.delayMs));
			}
		}
	}
	throw new Error(`${label} failed after ${options.attempts} attempts: ${String(lastError)}`);
}

/** A paid segment whose private-store put failed after its retries. */
export class SegmentStoreError extends Error {
	constructor(
		message: string,
		readonly rescuePath: string,
	) {
		super(message);
		this.name = "SegmentStoreError";
	}
}

/**
 * Store a generated (PAID) segment: the put is retried on its own — a failed
 * upload never discards the audio. When every attempt fails, the bytes are
 * kept in a local rescue file and the next run uploads THAT instead of
 * paying for a new generation.
 */
async function storeSegment(
	io: PipelineIo,
	key: string,
	audio: Uint8Array<ArrayBuffer>,
	rescuePath: string,
	retry: { attempts: number; delayMs: number },
): Promise<void> {
	try {
		await withRetry(
			() => io.privateStore.put(key, audio, "audio/mpeg"),
			retry,
			`store ${key}`,
			() => true,
		);
	} catch (error) {
		mkdirSync(dirname(rescuePath), { recursive: true });
		writeFileSync(rescuePath, audio);
		throw new SegmentStoreError(
			`${String(error)} — the generated audio is kept at ${rescuePath}; re-run voice to upload it (no new generation)`,
			rescuePath,
		);
	}
}

/**
 * A previous run's rescued segment for this exact input: upload it and
 * return true (the item is then done without a new paid request).
 */
async function recoverRescued(
	io: PipelineIo,
	item: ReturnType<typeof getItem>,
	hash: string,
	key: string,
	retry: { attempts: number; delayMs: number },
): Promise<Uint8Array<ArrayBuffer> | null> {
	const rescuePath = item?.output?.rescuePath;
	if (
		item?.status !== "failed" ||
		item.inputHash !== hash ||
		typeof rescuePath !== "string" ||
		!existsSync(rescuePath)
	) {
		return null;
	}
	const audio = new Uint8Array(readFileSync(rescuePath));
	await withRetry(
		() => io.privateStore.put(key, audio, "audio/mpeg"),
		retry,
		`store ${key}`,
		() => true,
	);
	rmSync(rescuePath, { force: true });
	return audio;
}

/** Group script lines into Text-to-Dialogue chunks (≤ budgetChars per
 * request — the resolved dialogue budget, ≤ DIALOGUE_MAX_VOICES distinct
 * voices). Greedy packing: the fewest sequential segments the budget needs. */
export function chunkLines(
	lines: SpeakerScript["lines"],
	cast: ReadonlyMap<string, ScriptCastMember>,
	budgetChars: number,
): DialogueChunk[] {
	const chunks: DialogueChunk[] = [];
	let current: DialogueChunk = [];
	let chars = 0;
	let voices = new Set<string>();
	for (const [index, line] of lines.entries()) {
		const member = cast.get(line.speaker);
		if (!member) {
			throw new Error(`speaker "${line.speaker}" (line ${index + 1}) is not in the cast`);
		}
		const lineChars = line.text.length;
		const voiceAdded = !voices.has(member.providerVoiceId);
		if (
			current.length > 0 &&
			(chars + lineChars > budgetChars || (voiceAdded && voices.size >= DIALOGUE_MAX_VOICES))
		) {
			chunks.push(current);
			current = [];
			chars = 0;
			voices = new Set();
		}
		current.push({
			index: index + 1,
			speaker: line.speaker,
			text: line.text,
			voiceId: member.providerVoiceId,
		});
		chars += lineChars;
		voices.add(member.providerVoiceId);
	}
	if (current.length > 0) {
		chunks.push(current);
	}
	return chunks;
}

/** Segment keys live under the story's pipeline namespace (retention). */
function segmentKey(manifest: Manifest, chapterNumber: number, name: string): string {
	return `pipeline/${manifest.storySlug}/${manifest.lang}/segments/ch${chapterNumber}/${name}`;
}

export type VoiceItemResult = {
	key: string;
	status: "skipped" | "generated" | "failed";
	costMicrosUsd: number | null;
};

/** Run voice generation for one chapter in the chosen mode. */

export type VoiceRun = {
	generated: number;
	/** Rescued segments (paid earlier, upload failed) uploaded this run. */
	recovered: number;
	skipped: number;
	failed: number;
	costMicrosUsd: number;
	requestIds: string[];
	/** What happened to each bookend this run (counted in the totals above too). */
	bookends: Record<BookendKind, "generated" | "recovered" | "skipped" | "failed">;
};

export async function runVoice(
	io: PipelineIo,
	manifest: Manifest,
	options: VoiceOptions,
): Promise<VoiceRun> {
	// No silent no-ops: a per-line redo is a LINE-mode concept — in dialogue
	// mode there are no per-line segments, so fail loudly (the CLI guards
	// this too; the function guard keeps direct API callers honest).
	if (options.mode === "dialogue" && options.redo !== null && options.redo !== "all") {
		throw new Error(
			`--redo <line-number> only applies to --mode line — in dialogue mode re-roll the episode's segment(s) with \`--redo all\`, or switch to --mode line for a per-line redo`,
		);
	}
	await requireAudioAllowed(io, manifest);
	const provider: SpeechProvider = io.elevenlabs ?? getElevenlabs(io);
	const retry = options.retry ?? { attempts: TTS_ATTEMPTS, delayMs: RETRY_DELAY_MS };
	const chapterNumber = options.chapterNumber;

	const script = await loadScript(io, manifest, chapterNumber);
	const cast = await loadCast(io, manifest, manifest.lang);
	const castBySpeaker = new Map(cast.map((member) => [member.character, member]));
	const dictionaries = await loadDictionaryLocator(io, manifest);

	// The bookends: approved text only (the lookup's reason names the
	// command that fixes it), voiced by the narrator's cast voice. Refused
	// BEFORE any request.
	const bookendsLookup = await readApprovedBookends(io, manifest, chapterNumber);
	if (!bookendsLookup.ok) {
		throw new Error(bookendsLookup.reason);
	}
	const approvedBookends = bookendsLookup.bookends;
	const narrator = castBySpeaker.get(NARRATOR_CHARACTER);
	if (!narrator) {
		throw new Error(
			`the ${manifest.lang} cast has no "${NARRATOR_CHARACTER}" — the bookends are spoken by the narrator's voice; add it with \`pnpm pipeline cast\``,
		);
	}
	const bookendModel = io.config.ELEVENLABS_MODEL || undefined;
	const bookendHashFor = (kind: BookendKind): string =>
		inputHash(
			approvedBookends[kind],
			narrator.providerVoiceId,
			JSON.stringify(narrator.settings),
			io.config.ELEVENLABS_MODEL,
			"bookend",
			JSON.stringify(dictionaries),
		);
	const pendingBookends = BOOKEND_KINDS.filter((kind) => {
		const item = getItem(manifest, bookendVoiceItemKey(chapterNumber, kind));
		return (
			options.redo === "all" ||
			(options.redoBookends ?? []).includes(kind) ||
			item?.status !== "done" ||
			item.inputHash !== bookendHashFor(kind)
		);
	});

	// The dialogue plan (chunking is budget-dependent): null outside
	// dialogue mode.
	const chunks: DialogueChunk[] =
		options.mode === "dialogue"
			? chunkLines(script.lines, castBySpeaker, dialogueChunkChars(io.config))
			: [];
	// The dialogue item hash INCLUDES the resolved budget: a budget change
	// re-renders instead of silently skipping (add-dialogue-voice-default).
	// It also includes each line's RESOLVED VOICE ID (amendment 2026-11-30):
	// the voice ids are render inputs — a cast swap must re-render, and a
	// speaker-name-only hash would skip and keep the previous voice's audio
	// (line mode already hashed the voice id; dialogue mode didn't).
	const chunkHashFor = (chunk: DialogueChunk): string =>
		inputHash(
			chunk
				.map((entry) => `${entry.index}:${entry.speaker}:${entry.voiceId}:${entry.text}`)
				.join("|"),
			"dialogue",
			io.config.ELEVENLABS_DIALOGUE_MODEL,
			String(dialogueChunkChars(io.config)),
		);

	// The line-mode render hash: every input that shapes the audio.
	const lineHashFor = (index: number): string => {
		const line = script.lines[index - 1];
		const member = castBySpeaker.get(line.speaker);
		if (!member) {
			throw new Error(`speaker "${line.speaker}" (line ${index}) is not in the cast`);
		}
		return inputHash(
			line.text,
			member.providerVoiceId,
			JSON.stringify(member.settings),
			io.config.ELEVENLABS_MODEL,
			"line",
			JSON.stringify(dictionaries),
		);
	};

	// Which items need generating? Done items skip; redo widens the set
	// (line mode: per-line items — the dialogue execution branch decides
	// per chunk from its budget-aware hashes).
	const pending = new Set<number>();
	const staleLines: number[] = [];
	for (let index = 1; index <= script.lines.length; index++) {
		const item = getItem(manifest, `voice:ch${chapterNumber}:line:${index}`);
		const mustRedo = options.redo === "all" || (options.redo !== null && options.redo === index);
		if (mustRedo || !item || item.status !== "done") {
			pending.add(index);
		} else if (options.mode === "line" && item.inputHash !== lineHashFor(index)) {
			staleLines.push(index);
		}
	}
	// No silent skip AND no silent regeneration: a done line rendered from
	// different inputs (script text, voice, settings, model, dictionary) is
	// stale — refuse and name the explicit redo instead of keeping old audio
	// or paying for new audio unasked.
	if (staleLines.length > 0) {
		throw new Error(
			`line(s) ${staleLines.join(", ")} of chapter ${chapterNumber} have finished audio from different inputs (script text, voice, settings, model or dictionary changed) — regenerate explicitly with \`--mode line --redo all\` (or \`--redo <line>\` per line)`,
		);
	}

	// The cost gate BEFORE the batch (estimate only covers what will run):
	// line mode estimates its pending lines; dialogue mode estimates the
	// chunks that will actually re-render.
	let estimate = 0;
	if (options.mode === "line") {
		for (const index of pending) {
			estimate += priceRequest(
				"elevenlabs:tts",
				`line ${index}`,
				script.lines[index - 1].text.length,
			).costMicros;
		}
	} else {
		for (const [chunkIndex, chunk] of chunks.entries()) {
			const item = getItem(manifest, `voice:ch${chapterNumber}:chunk:${chunkIndex + 1}`);
			const willRun =
				options.redo === "all" ||
				!item ||
				item.status !== "done" ||
				item.inputHash !== chunkHashFor(chunk);
			if (!willRun) {
				continue;
			}
			const totalChars = chunk.reduce((sum, entry) => sum + entry.text.length, 0);
			estimate += priceRequest(
				"elevenlabs:dialogue",
				`dialogue chunk ${chunkIndex + 1}`,
				totalChars,
			).costMicros;
		}
	}
	for (const kind of pendingBookends) {
		estimate += priceRequest(
			"elevenlabs:tts",
			`bookend ${kind}`,
			approvedBookends[kind].length,
		).costMicros;
	}
	const limitCheck = checkBatchLimit(estimate, costLimitMicros(io.config));
	if (!limitCheck.ok) {
		throw new Error(limitRefusalMessage(limitCheck));
	}

	let generated = 0;
	let recovered = 0;
	let failed = 0;
	let costMicrosUsd = 0;
	let updated = manifest;
	const requestIds: string[] = [];
	const rescueDir =
		options.rescueDir ??
		join(import.meta.dirname, "..", "work", manifest.storySlug, "rescue", manifest.lang);
	// Every finished (paid) item is persisted at once: a crash mid-batch
	// never loses the record of audio that was already bought.
	const persist = async (): Promise<void> => {
		await writeManifest(io.state, updated);
	};

	if (options.mode === "line") {
		for (const index of pending) {
			const line = script.lines[index - 1];
			const member = castBySpeaker.get(line.speaker);
			if (!member) {
				throw new Error(`speaker "${line.speaker}" (line ${index}) is not in the cast`);
			}
			const hash = lineHashFor(index);
			const itemKey = `voice:ch${chapterNumber}:line:${index}`;
			const label = `line ${index} (${line.speaker})`;
			const model = io.config.ELEVENLABS_MODEL || undefined;
			const name = `line-${String(index).padStart(3, "0")}.mp3`;
			const key = segmentKey(updated, chapterNumber, name);
			const rescued = await recoverRescued(io, getItem(updated, itemKey), hash, key, retry);
			if (rescued) {
				// The audio was paid for on an earlier run; only the upload
				// was missing (the item already carries its cost).
				updated = upsertItem(updated, itemKey, {
					status: "done",
					inputHash: hash,
					output: { segmentKey: key, bytes: rescued.length, speaker: line.speaker, model },
				});
				recovered += 1;
				await persist();
				continue;
			}
			let audio: Uint8Array<ArrayBuffer>;
			try {
				audio = await withRetry(
					() =>
						provider.ttsLine({
							voiceId: member.providerVoiceId,
							text: line.text,
							modelId: model,
							pronunciationDictionaryLocators: dictionaries,
							voiceSettings: member.settings ?? undefined,
						}),
					retry,
					label,
				);
			} catch (error) {
				// The spec's scenario: this line is marked failed, the other
				// lines are kept, the step can be resumed later.
				failed += 1;
				updated = upsertItem(updated, itemKey, {
					status: "failed",
					inputHash: hash,
					attempts: retry.attempts,
					error: String(error),
				});
				await persist();
				continue;
			}
			const cost = priceRequest("elevenlabs:tts", label, line.text.length).costMicros;
			costMicrosUsd += cost;
			try {
				await storeSegment(io, key, audio, join(rescueDir, `ch${chapterNumber}-${name}`), retry);
			} catch (error) {
				failed += 1;
				updated = upsertItem(updated, itemKey, {
					status: "failed",
					inputHash: hash,
					attempts: retry.attempts,
					costMicrosUsd: cost,
					output: {
						segmentKey: key,
						speaker: line.speaker,
						model,
						rescuePath: error instanceof SegmentStoreError ? error.rescuePath : null,
					},
					error: String(error),
				});
				await persist();
				continue;
			}
			updated = upsertItem(updated, itemKey, {
				status: "done",
				inputHash: hash,
				attempts: retry.attempts,
				costMicrosUsd: cost,
				output: { segmentKey: key, bytes: audio.length, speaker: line.speaker, model },
			});
			generated += 1;
			await persist();
		}
	} else {
		// Text-to-Dialogue: the precomputed chunks, previous_request_ids
		// continuity, budget-aware hashes.
		const previous: string[] = [];
		const model = io.config.ELEVENLABS_DIALOGUE_MODEL || undefined;
		for (const [chunkIndex, chunk] of chunks.entries()) {
			const itemKey = `voice:ch${chapterNumber}:chunk:${chunkIndex + 1}`;
			const item = getItem(updated, itemKey);
			const chunkHash = chunkHashFor(chunk);
			const mustRedo = options.redo === "all";
			if (!mustRedo && item?.status === "done" && item.inputHash === chunkHash) {
				if (typeof item.output?.requestId === "string") {
					previous.push(item.output.requestId);
				}
				continue;
			}
			const name = `chunk-${String(chunkIndex + 1).padStart(3, "0")}.mp3`;
			const key = segmentKey(updated, chapterNumber, name);
			const lineIndexes = chunk.map((entry) => entry.index);
			const rescued = mustRedo ? null : await recoverRescued(io, item, chunkHash, key, retry);
			if (rescued) {
				const requestId = item?.output?.requestId;
				updated = upsertItem(updated, itemKey, {
					status: "done",
					inputHash: chunkHash,
					output: {
						segmentKey: key,
						bytes: rescued.length,
						lineIndexes,
						requestId: typeof requestId === "string" ? requestId : null,
						model,
					},
				});
				if (typeof requestId === "string") {
					previous.push(requestId);
				}
				recovered += 1;
				await persist();
				continue;
			}
			const inputs: DialogueInput[] = chunk.map((entry) => ({
				text: entry.text,
				voiceId: entry.voiceId,
			}));
			const label = `dialogue chunk ${chunkIndex + 1}`;
			const totalChars = chunk.reduce((sum, entry) => sum + entry.text.length, 0);
			let result: { audio: Uint8Array<ArrayBuffer>; requestId: string | null };
			try {
				result = await withRetry(
					() =>
						provider.dialogueChunk({
							inputs,
							modelId: model,
							previousRequestIds: [...previous].slice(-DIALOGUE_MAX_PREVIOUS_REQUEST_IDS),
							pronunciationDictionaryLocators: dictionaries,
						}),
					retry,
					label,
				);
			} catch (error) {
				failed += 1;
				updated = upsertItem(updated, itemKey, {
					status: "failed",
					inputHash: chunkHash,
					attempts: retry.attempts,
					error: String(error),
				});
				await persist();
				continue;
			}
			const cost = priceRequest("elevenlabs:dialogue", label, totalChars).costMicros;
			costMicrosUsd += cost;
			if (result.requestId) {
				previous.push(result.requestId);
				requestIds.push(result.requestId);
			}
			try {
				await storeSegment(
					io,
					key,
					result.audio,
					join(rescueDir, `ch${chapterNumber}-${name}`),
					retry,
				);
			} catch (error) {
				failed += 1;
				updated = upsertItem(updated, itemKey, {
					status: "failed",
					inputHash: chunkHash,
					attempts: retry.attempts,
					costMicrosUsd: cost,
					output: {
						segmentKey: key,
						lineIndexes,
						requestId: result.requestId,
						model,
						rescuePath: error instanceof SegmentStoreError ? error.rescuePath : null,
					},
					error: String(error),
				});
				await persist();
				continue;
			}
			updated = upsertItem(updated, itemKey, {
				status: "done",
				inputHash: chunkHash,
				attempts: retry.attempts,
				costMicrosUsd: cost,
				output: {
					segmentKey: key,
					bytes: result.audio.length,
					lineIndexes,
					requestId: result.requestId,
					model,
				},
			});
			generated += 1;
			await persist();
		}
	}

	// The bookends: single-voice TTS of the approved text (line-mode request
	// shape), same retry / rescue / per-item persistence as a story line.
	const bookendOutcome: VoiceRun["bookends"] = { intro: "skipped", outro: "skipped" };
	for (const kind of pendingBookends) {
		const text = approvedBookends[kind];
		const hash = bookendHashFor(kind);
		const itemKey = bookendVoiceItemKey(chapterNumber, kind);
		const label = `bookend ${kind}`;
		// Keyed by content digest: a new approval renders to a new key, so the
		// previous take stays retained (rollback) and nothing overwrites it.
		const name = `${kind}.${hash.slice(0, 16)}.mp3`;
		const key = segmentKey(updated, chapterNumber, name);
		const output = {
			segmentKey: key,
			speaker: NARRATOR_CHARACTER,
			model: bookendModel,
			textSha256: bookendTextDigest(text),
			approvalDigest: approvedBookends.digest,
		};
		const rescued =
			options.redo === "all" || (options.redoBookends ?? []).includes(kind)
				? null
				: await recoverRescued(io, getItem(updated, itemKey), hash, key, retry);
		if (rescued) {
			updated = upsertItem(updated, itemKey, {
				status: "done",
				inputHash: hash,
				output: { ...output, bytes: rescued.length },
			});
			recovered += 1;
			bookendOutcome[kind] = "recovered";
			await persist();
			continue;
		}
		let audio: Uint8Array<ArrayBuffer>;
		try {
			audio = await withRetry(
				() =>
					provider.ttsLine({
						voiceId: narrator.providerVoiceId,
						text,
						modelId: bookendModel,
						pronunciationDictionaryLocators: dictionaries,
						voiceSettings: narrator.settings ?? undefined,
					}),
				retry,
				label,
			);
		} catch (error) {
			failed += 1;
			bookendOutcome[kind] = "failed";
			updated = upsertItem(updated, itemKey, {
				status: "failed",
				inputHash: hash,
				attempts: retry.attempts,
				error: String(error),
			});
			await persist();
			continue;
		}
		const cost = priceRequest("elevenlabs:tts", label, text.length).costMicros;
		costMicrosUsd += cost;
		try {
			await storeSegment(io, key, audio, join(rescueDir, `ch${chapterNumber}-${name}`), retry);
		} catch (error) {
			failed += 1;
			bookendOutcome[kind] = "failed";
			updated = upsertItem(updated, itemKey, {
				status: "failed",
				inputHash: hash,
				attempts: retry.attempts,
				costMicrosUsd: cost,
				output: {
					...output,
					rescuePath: error instanceof SegmentStoreError ? error.rescuePath : null,
				},
				error: String(error),
			});
			await persist();
			continue;
		}
		updated = upsertItem(updated, itemKey, {
			status: "done",
			inputHash: hash,
			attempts: retry.attempts,
			costMicrosUsd: cost,
			output: { ...output, bytes: audio.length },
		});
		generated += 1;
		bookendOutcome[kind] = "generated";
		await persist();
	}

	// The step is done when every line/chunk AND both bookends have a
	// segment; a failure keeps the step open (resumable later). The
	// completed mode is RECORDED (decision 3) — master's segment-plan
	// selection reads it.
	const allKeys = [
		...(options.mode === "line"
			? script.lines.map((_, i) => `voice:ch${chapterNumber}:line:${i + 1}`)
			: chunks.map((_, i) => `voice:ch${chapterNumber}:chunk:${i + 1}`)),
		...BOOKEND_KINDS.map((kind) => bookendVoiceItemKey(chapterNumber, kind)),
	];
	const complete = allKeys.every((key) => getItem(updated, key)?.status === "done");
	updated = setStepState(updated, "voice", {
		done: complete,
		blocked: complete
			? undefined
			: `${failed} segment(s) failed — resume with \`pnpm pipeline voice\``,
		mode: options.mode,
	});
	await writeManifest(io.state, updated);

	return {
		generated,
		recovered,
		skipped: allKeys.length - generated - recovered - failed,
		failed,
		costMicrosUsd,
		requestIds,
		bookends: bookendOutcome,
	};
}
