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
// Rules the tests pin:
// - resumable: items whose input hash is unchanged are skipped;
// - no silent regeneration: audio is NEVER regenerated for a done item —
//   only `--redo all|<line>` re-runs it (non-deterministic speech);
// - cost: the batch estimate is checked against PIPELINE_COST_LIMIT_USD
//   BEFORE any request; each request's cost lands in the manifest.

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
import { loadCast, requireEnglishEditor, type ScriptCastMember } from "./script";

const scriptRowSchema = z.object({ script_json: z.string().nullish() });

export type VoiceMode = "line" | "dialogue";

/** The default voice mode (add-dialogue-voice-default decision 1): the
 * continuous dialogue performance; `--mode line` opts into per-line repair. */
export const DEFAULT_VOICE_MODE: VoiceMode = "dialogue";

export type VoiceOptions = {
	chapterNumber: number;
	mode: VoiceMode;
	/** null → resume (skip done items); a line number → redo just that line; "all" → redo everything. */
	redo: number | "all" | null;
	retry?: { attempts: number; delayMs: number };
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

async function loadScript(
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

/** §7.7's retry policy, injectable for tests. */
export async function withRetry<T>(
	fn: () => Promise<T>,
	options: { attempts: number; delayMs: number },
	label: string,
): Promise<T> {
	let lastError: unknown;
	for (let attempt = 1; attempt <= options.attempts; attempt++) {
		try {
			return await fn();
		} catch (error) {
			lastError = error;
			if (attempt < options.attempts) {
				await new Promise((resolve) => setTimeout(resolve, options.delayMs));
			}
		}
	}
	throw new Error(`${label} failed after ${options.attempts} attempts: ${String(lastError)}`);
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
	skipped: number;
	failed: number;
	costMicrosUsd: number;
	requestIds: string[];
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

	// Which items need generating? Done items skip; redo widens the set
	// (line mode: per-line items — the dialogue execution branch decides
	// per chunk from its budget-aware hashes).
	const pending = new Set<number>();
	for (let index = 1; index <= script.lines.length; index++) {
		const item = getItem(manifest, `voice:ch${chapterNumber}:line:${index}`);
		const mustRedo = options.redo === "all" || (options.redo !== null && options.redo === index);
		if (mustRedo || !item || item.status !== "done") {
			pending.add(index);
		}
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
	const limitCheck = checkBatchLimit(estimate, costLimitMicros(io.config));
	if (!limitCheck.ok) {
		throw new Error(limitRefusalMessage(limitCheck));
	}

	let generated = 0;
	let failed = 0;
	let costMicrosUsd = 0;
	let updated = manifest;
	const requestIds: string[] = [];

	if (options.mode === "line") {
		for (const index of pending) {
			const line = script.lines[index - 1];
			const member = castBySpeaker.get(line.speaker);
			if (!member) {
				throw new Error(`speaker "${line.speaker}" (line ${index}) is not in the cast`);
			}
			const hash = inputHash(
				line.text,
				member.providerVoiceId,
				JSON.stringify(member.settings),
				io.config.ELEVENLABS_MODEL,
				"line",
				JSON.stringify(dictionaries),
			);
			const label = `line ${index} (${line.speaker})`;
			try {
				const audio = await withRetry(
					() =>
						provider.ttsLine({
							voiceId: member.providerVoiceId,
							text: line.text,
							modelId: io.config.ELEVENLABS_MODEL || undefined,
							pronunciationDictionaryLocators: dictionaries,
							voiceSettings: member.settings ?? undefined,
						}),
					retry,
					label,
				);
				const key = segmentKey(
					updated,
					chapterNumber,
					`line-${String(index).padStart(3, "0")}.mp3`,
				);
				await io.privateStore.put(key, audio, "audio/mpeg");
				const cost = priceRequest("elevenlabs:tts", label, line.text.length).costMicros;
				updated = upsertItem(updated, `voice:ch${chapterNumber}:line:${index}`, {
					status: "done",
					inputHash: hash,
					attempts: retry.attempts,
					costMicrosUsd: cost,
					output: { segmentKey: key, bytes: audio.length, speaker: line.speaker },
				});
				generated += 1;
				costMicrosUsd += cost;
			} catch (error) {
				// The spec's scenario: this line is marked failed, the other
				// lines are kept, the step can be resumed later.
				failed += 1;
				updated = upsertItem(updated, `voice:ch${chapterNumber}:line:${index}`, {
					status: "failed",
					inputHash: hash,
					attempts: retry.attempts,
					error: String(error),
				});
			}
		}
	} else {
		// Text-to-Dialogue: the precomputed chunks, previous_request_ids
		// continuity, budget-aware hashes.
		const previous: string[] = [];
		for (const [chunkIndex, chunk] of chunks.entries()) {
			const itemKey = `voice:ch${chapterNumber}:chunk:${chunkIndex + 1}`;
			const item = getItem(updated, itemKey);
			const chunkHash = chunkHashFor(chunk);
			const mustRedo = options.redo === "all";
			if (!mustRedo && item?.status === "done" && item.inputHash === chunkHash) {
				continue;
			}
			const inputs: DialogueInput[] = chunk.map((entry) => ({
				text: entry.text,
				voiceId: entry.voiceId,
			}));
			const label = `dialogue chunk ${chunkIndex + 1}`;
			const totalChars = chunk.reduce((sum, entry) => sum + entry.text.length, 0);
			try {
				const result = await withRetry(
					() =>
						provider.dialogueChunk({
							inputs,
							modelId: io.config.ELEVENLABS_DIALOGUE_MODEL || undefined,
							previousRequestIds: [...previous].slice(-DIALOGUE_MAX_PREVIOUS_REQUEST_IDS),
							pronunciationDictionaryLocators: dictionaries,
						}),
					retry,
					label,
				);
				const key = segmentKey(
					updated,
					chapterNumber,
					`chunk-${String(chunkIndex + 1).padStart(3, "0")}.mp3`,
				);
				await io.privateStore.put(key, result.audio, "audio/mpeg");
				const cost = priceRequest("elevenlabs:dialogue", label, totalChars).costMicros;
				updated = upsertItem(updated, itemKey, {
					status: "done",
					inputHash: chunkHash,
					attempts: retry.attempts,
					costMicrosUsd: cost,
					output: {
						segmentKey: key,
						bytes: result.audio.length,
						lineIndexes: chunk.map((entry) => entry.index),
						requestId: result.requestId,
					},
				});
				if (result.requestId) {
					previous.push(result.requestId);
					requestIds.push(result.requestId);
				}
				generated += 1;
				costMicrosUsd += cost;
			} catch (error) {
				failed += 1;
				updated = upsertItem(updated, itemKey, {
					status: "failed",
					inputHash: chunkHash,
					attempts: retry.attempts,
					error: String(error),
				});
			}
		}
	}

	// The step is done when every line/chunk has a segment; a failure keeps
	// the step open (resumable later). The completed mode is RECORDED
	// (decision 3) — master's segment-plan selection reads it.
	const allKeys =
		options.mode === "line"
			? script.lines.map((_, i) => `voice:ch${chapterNumber}:line:${i + 1}`)
			: chunks.map((_, i) => `voice:ch${chapterNumber}:chunk:${i + 1}`);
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
		skipped: allKeys.length - generated - failed,
		failed,
		costMicrosUsd,
		requestIds,
	};
}
