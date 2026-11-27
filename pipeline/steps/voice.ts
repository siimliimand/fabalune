// The `voice` step (tasks 3.1 + 3.2): TTS → segments in the private bucket.
//
// Line-by-line (default, the unejutumaa.ee-proven mode): ONE TTS request
// per line, §7.7's retry policy (3 attempts, 2 s apart), each segment kept
// so a single line can be redone and the episode re-merged.
//
// `--mode dialogue` (task 3.2, Text-to-Dialogue): lines are grouped into
// chunks of ≤ 2000 characters (≤ 10 distinct voices per request), and each
// chunk conditions on the last ≤ 3 request ids for prosodic continuity.
// Both modes share the retry/resume/cost machinery, so the first-title run
// (task 6.3) compares them fairly — the C02 evidence.
//
// Rules the tests pin:
// - resumable: items whose input hash is unchanged are skipped;
// - no silent regeneration: audio is NEVER regenerated for a done item —
//   only `--redo <line>|all` re-runs it (non-deterministic speech);
// - cost: the batch estimate is checked against PIPELINE_COST_LIMIT_USD
//   BEFORE any request; each request's cost lands in the manifest.

import { z } from "zod";
import { checkBatchLimit, limitRefusalMessage } from "../../src/lib/pipeline/cost";
import { priceRequest } from "../../src/lib/pipeline/pricing";
import { parseSpeakerScript, type SpeakerScript } from "../../src/lib/pipeline/script";
import { costLimitMicros } from "../config";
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
	DIALOGUE_CHUNK_CHARS,
	DIALOGUE_MAX_PREVIOUS_REQUEST_IDS,
	RETRY_DELAY_MS,
	TTS_ATTEMPTS,
} from "../providers/elevenlabs";
import { loadCast, requireEnglishEditor, type ScriptCastMember } from "./script";

const scriptRowSchema = z.object({ script_json: z.string().nullish() });

export type VoiceMode = "line" | "dialogue";

export type VoiceOptions = {
	chapterNumber: number;
	mode: VoiceMode;
	/** null → resume (skip done items); a line number → redo just that line; "all" → redo everything. */
	redo: number | "all" | null;
	retry?: { attempts: number; delayMs: number };
};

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

/** Group script lines into Text-to-Dialogue chunks (≤ 2000 chars, ≤ 10 voices). */
export function chunkLines(
	lines: SpeakerScript["lines"],
	cast: ReadonlyMap<string, ScriptCastMember>,
): Array<Array<{ index: number; speaker: string; text: string; voiceId: string }>> {
	const chunks: Array<Array<{ index: number; speaker: string; text: string; voiceId: string }>> =
		[];
	let current: Array<{ index: number; speaker: string; text: string; voiceId: string }> = [];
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
			(chars + lineChars > DIALOGUE_CHUNK_CHARS || (voiceAdded && voices.size >= 10))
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
	await requireAudioAllowed(io, manifest);
	const provider: SpeechProvider = io.elevenlabs ?? getElevenlabs(io);
	const retry = options.retry ?? { attempts: TTS_ATTEMPTS, delayMs: RETRY_DELAY_MS };
	const chapterNumber = options.chapterNumber;

	const script = await loadScript(io, manifest, chapterNumber);
	const cast = await loadCast(io, manifest, manifest.lang);
	const castBySpeaker = new Map(cast.map((member) => [member.character, member]));
	const dictionaries = await loadDictionaryLocator(io, manifest);

	// Which items need generating? Done items skip; redo widens the set.
	const pending = new Set<number>();
	for (let index = 1; index <= script.lines.length; index++) {
		const item = getItem(manifest, `voice:ch${chapterNumber}:line:${index}`);
		const mustRedo = options.redo === "all" || (options.redo !== null && options.redo === index);
		if (mustRedo || !item || item.status !== "done") {
			pending.add(index);
		}
	}

	// The cost gate BEFORE the batch (estimate only covers what will run).
	let estimate = 0;
	for (const index of pending) {
		const rateKey = options.mode === "dialogue" ? "elevenlabs:dialogue" : "elevenlabs:tts";
		estimate += priceRequest(
			rateKey,
			`line ${index}`,
			script.lines[index - 1].text.length,
		).costMicros;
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
		// Text-to-Dialogue: chunks with previous_request_ids continuity.
		const chunks = chunkLines(script.lines, castBySpeaker);
		const previous: string[] = [];
		for (const [chunkIndex, chunk] of chunks.entries()) {
			const itemKey = `voice:ch${chapterNumber}:chunk:${chunkIndex + 1}`;
			const item = getItem(updated, itemKey);
			const chunkHash = inputHash(
				chunk.map((entry) => `${entry.index}:${entry.speaker}:${entry.text}`).join("|"),
				"dialogue",
				io.config.ELEVENLABS_DIALOGUE_MODEL,
			);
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
	// the step open (resumable later).
	const allKeys =
		options.mode === "line"
			? script.lines.map((_, i) => `voice:ch${chapterNumber}:line:${i + 1}`)
			: chunkLines(script.lines, castBySpeaker).map(
					(_, i) => `voice:ch${chapterNumber}:chunk:${i + 1}`,
				);
	const complete = allKeys.every((key) => getItem(updated, key)?.status === "done");
	updated = setStepState(updated, "voice", {
		done: complete,
		blocked: complete
			? undefined
			: `${failed} segment(s) failed — resume with \`pnpm pipeline voice\``,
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
