// The `master` step (task 3.3, §7.7's chain, design decision 6; chain v7 =
// add-audio-bookends: the spoken intro and outro):
//
//   [intro, story segments…, outro] → concat with pause_after_ms silences
//   (capped at 5 s), short natural pauses around the bookends and
//   per-speaker gain → 3-second tail fade-out → two-pass loudnorm (−16 LUFS,
//   TP ≤ −1.5 dBTP) → makeup+limiter FIXED-POINT centering (chain v5:
//   measured POST-limit) → MP3 CBR 96 kbps mono 44.1 kHz, MEASURED AS
//   ENCODED (chain v3) → compensated-ceiling re-converge when the codec's
//   true-peak overshoot crosses the bar.
//
// The episode file is speech only: the bedtime music is played by the
// player after the episode (owner decision 2026-12-02), never mixed in.
//
// The MEASUREMENT is the gate: `qa` re-measures the mastered file and
// compares against the same tolerances.
//
// Timings (audio-narration "Timings") fall out of the concat prep: every
// segment is probed, so the manifest records each line's start/end in the
// mastered file — plus the intro and outro entries (`kind`), so story-line
// offsets already include the intro's length.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	LUFS_TOLERANCE_LU,
	MAX_TRUE_PEAK_DBTP,
	TARGET_LUFS,
} from "../../src/lib/pipeline/qa-metrics";
import { MAX_PAUSE_MS } from "../../src/lib/pipeline/script";
import type { PipelineIo } from "../context";
import {
	getItem,
	inputHash,
	type Manifest,
	setStepState,
	upsertItem,
	writeManifest,
} from "../io/manifest";
import { readApprovedBookends } from "./bookends";
import {
	BOOKEND_KINDS,
	type BookendKind,
	bookendTextDigest,
	bookendVoiceItemKey,
	NARRATOR_CHARACTER,
} from "./voice";

/**
 * The mastering chain version: bump on ANY change to the DSP chain below.
 * It rides the master item's input hash so a chain change re-encodes
 * instead of serving a master from the old chain (the plan hash already
 * covers segment content, gains, the ceiling and the target — the chain
 * SHAPE is the one input they can't see). v3 (2026-12-01) added the
 * encoded-artifact measurement + compensated-ceiling re-cap; v4 (same
 * day) re-ran the full converge at the compensated ceiling; v5 (same
 * day) made the converge itself measure POST-limit — a fixed point on
 * the limited result — because the limiting removes loudness the
 * pre-limit measurement never sees (negligible at the shallow default
 * ceiling, ~1.2 LU at a deep compensated one: Little Red Riding Hood
 * measured −17.2 LUFS under v4). v6 (add-audio-bookends) assembles
 * [intro, story, outro]: the approved bookends around the story.
 */
export const MASTER_CHAIN_VERSION = 7;

/** The breath after the intro before the story starts (chain v6). */
export const INTRO_PAUSE_AFTER_MS = 800;

/**
 * The minimum pause between the story's last segment and the outro (chain
 * v6): a line-mode script's own last pause wins when it is longer.
 */
export const OUTRO_PAUSE_BEFORE_MS = 1000;

/** The published format: MP3 CBR 96 kbps mono 44.1 kHz (§7.7). */
export const MASTER_ARGS = [
	"-c:a",
	"libmp3lame",
	"-b:a",
	"96k",
	"-ar",
	"44100",
	"-ac",
	"1",
] as const;

/**
 * The alimiter sample-peak ceiling. The MP3 encode REGENERATES peaks: a
 * −1.8 dBFS ceiling measured −0.88 dBTP after the 96 kbps decode (Hansel and
 * Gretel, 2026-11-30 — ~0.9 dB of codec + intersample overshoot). −2.5 dBFS
 * leaves the post-codec true peak ≈ −1.6, safely under the QA bar's −1.5.
 */
export const LIMITER_CEILING_DBFS = -2.5;
export const LIMITER_CEILING_LINEAR = 10 ** (LIMITER_CEILING_DBFS / 20);

/**
 * The loudnorm PASS-2 true-peak target (chain v7). Pass 2 previously asked for
 * TP −1.5 — just ABOVE the limiter's −2.5 ceiling — so on a hot dialogue render
 * (intermediate TP ≈ −0.2 dBFS) the linear clamp left the normalized PCM with
 * no headroom: the converge's first gain step drove peaks into the limiter,
 * and the limiting distortion is exactly what a 96 kbps mono MP3 cannot carry
 * (the decoded loudness dropped ~1.4 LU below the converged PCM; the
 * compensation loop then misread the codec overshoot as a TP problem and
 * lowered the ceiling into a limiting spiral — rumpelstiltskin de, 2026-12-03).
 * Targeting TP −4.5 leaves ~2 dB of limiter headroom for the converge, so the
 * limiter stays idle and the MP3 inherits the measured PCM. The QA bars
 * (−16 ±1 LU, TP ≤ −1.5 dBTP) are unchanged — the encode still converges to
 * −16 LUFS; only its peaks sit cooler.
 */
export const PASS_2_TP_DBTP = -4.5;

/**
 * Safety margin under the QA bar on a codec-overshoot retry: the retry
 * lands at a predicted −1.7 dBTP instead of scraping the −1.5 bar, so a
 * slightly larger overshoot on the harder-limited audio still passes.
 */
export const CODEC_RETRY_MARGIN_DB = 0.2;

/**
 * The ceiling for a re-encode after the codec's true-peak overshoot pushed
 * the encoded master over the QA bar (chain v3, 2026-12-01): the WAV-side
 * converge limits in the PCM domain, but the 96 kbps encode REGENERATES
 * peaks above the ceiling — +0.9 dB on Hansel and Gretel, +1.4 dB on the
 * dialogue-dense Little Red Riding Hood read, which landed −1.08 dBTP and
 * failed QA. The encode ADDED (encoded − ceiling); subtract that amount
 * again from the ceiling, plus the margin. Pure so tests pin the
 * arithmetic.
 */
export function compensatedCeilingDbfs(ceilingDbfs: number, encodedTruePeakDbtp: number): number {
	const codecAdded = encodedTruePeakDbtp - ceilingDbfs;
	return ceilingDbfs - codecAdded - CODEC_RETRY_MARGIN_DB;
}

/**
 * The static makeup gain that centers the integrated loudness on the target
 * (design amendment 2026-11-30): when linear loudnorm's TP clamp backed the
 * gain off, the output lands below −16 and a small, exact correction brings
 * it to center before the limiter — the limiter then only shaves peaks, and
 * gated loudness barely moves. Pure so tests pin the arithmetic.
 */
export function makeupGainDb(measuredLufs: number, targetLufs: number): number {
	const delta = targetLufs - measuredLufs;
	// Nothing to do within ±0.05 LU — the encode chain's own variance.
	return Math.abs(delta) < 0.05 ? 0 : delta;
}

export type MasterOptions = {
	chapterNumber: number;
	/** Override the per-speaker gain (dB) — defaults come from voices.settings_json.gain_db ?? 0. */
	gainDb?: number;
	/** Executable override for tests (defaults to "ffmpeg"). */
	ffmpegBin?: string;
};

export type SegmentPlanEntry = {
	lineIndex: number | null;
	speaker: string;
	segmentKey: string;
	pauseAfterMs: number;
	gainDb: number;
};

/** sha256 hex of a byte buffer (the master content digest). */
export function sha256Hex(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

/** ffmpeg/ffprobe wrapper: args in, stderr+stdout out. */
export function run(
	bin: string,
	args: readonly string[],
): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		execFile(bin, [...args], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
			if (error) {
				reject(new Error(`${bin} failed: ${stderr || error.message}`));
			} else {
				resolve({ stdout, stderr });
			}
		});
	});
}

export async function probeDurationSeconds(file: string, ffprobeBin: string): Promise<number> {
	const { stdout } = await run(ffprobeBin, [
		"-v",
		"error",
		"-show_entries",
		"format=duration",
		"-of",
		"default=noprint_wrappers=1:nokey=1",
		file,
	]);
	const seconds = Number.parseFloat(stdout.trim());
	if (!Number.isFinite(seconds)) {
		throw new Error(`ffprobe could not read a duration from ${file}`);
	}
	return seconds;
}

/**
 * The loudnorm pass-1 JSON (printed to stderr): parse the measured_* fields
 * the second pass needs. A non-finite measurement (-inf: silent audio)
 * throws — a silent input is a generation bug, and the qa gate would refuse
 * it anyway; mastering never silently passes it through.
 */
export function parseLoudnormMeasurements(
	log: string,
	silentHint = "check the voice segments (fix with `pnpm pipeline voice --redo all`)",
): {
	inputI: number;
	inputTp: number;
	inputLra: number;
	inputThresh: number;
	targetOffset: number;
} {
	const match = log.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
	if (!match) {
		throw new Error(`loudnorm produced no measurement JSON:\n${log.slice(-400)}`);
	}
	const parsed = JSON.parse(match[0]) as Record<string, string>;
	const measured = {
		inputI: Number.parseFloat(parsed.input_i),
		inputTp: Number.parseFloat(parsed.input_tp),
		inputLra: Number.parseFloat(parsed.input_lra),
		inputThresh: Number.parseFloat(parsed.input_thresh),
		targetOffset: Number.parseFloat(parsed.target_offset ?? "0"),
	};
	if (!Number.isFinite(measured.inputI) || !Number.isFinite(measured.inputTp)) {
		throw new Error(
			`the intermediate audio measures ${parsed.input_i} LUFS — it is silent. A silent master is a generation bug: ${silentHint}.`,
		);
	}
	return measured;
}

/**
 * Build the segment plan from the voice step's manifest items, reading the
 * voice step's RECORDED mode (add-dialogue-voice-default decision 4):
 *
 *   - mode "dialogue" → ONLY chunk items build the plan (a stray done line
 *     item from an earlier state must never silently master over the
 *     dialogue render);
 *   - mode "line" → ONLY line items;
 *   - absent mode (every archived manifest, e.g. the staged pigs) → the
 *     legacy lines-first heuristic, exactly the pre-mode behavior.
 *
 * Line mode plans carry the script's pause_after_ms (capped 5 s); dialogue
 * chunks carry gap 0 — their pauses are already spoken.
 */
export function buildSegmentPlan(
	manifest: Manifest,
	chapterNumber: number,
	script: {
		lines: ReadonlyArray<{ speaker: string; pause_after_ms: number }>;
	},
): SegmentPlanEntry[] {
	const voiceMode = manifest.steps.voice?.mode;
	const lineEntries = lineSegmentEntries(manifest, chapterNumber, script);
	if (voiceMode === "dialogue") {
		return chunkSegmentEntries(manifest, chapterNumber);
	}
	if (voiceMode === "line" || lineEntries.length > 0) {
		return lineEntries;
	}
	// Legacy fallback (no recorded mode, no line items): dialogue chunks.
	return chunkSegmentEntries(manifest, chapterNumber);
}

/** Per-line plan entries over consecutive done `voice:chN:line:i` items. */
function lineSegmentEntries(
	manifest: Manifest,
	chapterNumber: number,
	script: {
		lines: ReadonlyArray<{ speaker: string; pause_after_ms: number }>;
	},
): SegmentPlanEntry[] {
	const entries: SegmentPlanEntry[] = [];
	for (let index = 1; ; index++) {
		const item = getItem(manifest, `voice:ch${chapterNumber}:line:${index}`);
		if (item?.status !== "done") {
			break;
		}
		const output = item.output ?? {};
		const line = script.lines[index - 1];
		entries.push({
			lineIndex: index,
			speaker: String(output.speaker ?? line.speaker),
			segmentKey: String(output.segmentKey),
			pauseAfterMs: Math.min(line.pause_after_ms, MAX_PAUSE_MS),
			gainDb: 0,
		});
	}
	return entries;
}

/** Per-chunk plan entries over consecutive done `voice:chN:chunk:i` items. */
function chunkSegmentEntries(manifest: Manifest, chapterNumber: number): SegmentPlanEntry[] {
	const entries: SegmentPlanEntry[] = [];
	for (let chunk = 1; ; chunk++) {
		const item = getItem(manifest, `voice:ch${chapterNumber}:chunk:${chunk}`);
		if (item?.status !== "done") {
			break;
		}
		const output = item.output ?? {};
		entries.push({
			lineIndex: null,
			speaker: "dialogue",
			segmentKey: String(output.segmentKey),
			pauseAfterMs: 0,
			gainDb: 0,
		});
	}
	return entries;
}

/**
 * The voice items a chapter's master is built from, by the SAME selection
 * buildSegmentPlan applies (recorded mode → that mode's items; absent mode →
 * lines first, else chunks). Publish sums these items' costs and records the
 * model of the mode actually used.
 */
export function masterVoiceItems(
	manifest: Manifest,
	chapterNumber: number,
): { mode: "line" | "dialogue"; keys: string[] } {
	const consecutive = (kind: "line" | "chunk"): string[] => {
		const keys: string[] = [];
		for (let index = 1; ; index++) {
			const key = `voice:ch${chapterNumber}:${kind}:${index}`;
			if (getItem(manifest, key)?.status !== "done") {
				break;
			}
			keys.push(key);
		}
		return keys;
	};
	const voiceMode = manifest.steps.voice?.mode;
	if (voiceMode === "dialogue") {
		return { mode: "dialogue", keys: consecutive("chunk") };
	}
	const lines = consecutive("line");
	if (voiceMode === "line" || lines.length > 0) {
		return { mode: "line", keys: lines };
	}
	return { mode: "dialogue", keys: consecutive("chunk") };
}

/**
 * The shared loudness converge + encode (chain v5 + v3 semantics), reused by
 * the master and by `music` (the bedtime loop): makeup + limiter fixed point
 * measured POST-limit on the PCM, one encode, then the ENCODED file is
 * measured; a true peak over the bar (or a loudness miss) re-converges at a
 * compensated ceiling, at most twice. Returns the encoded measurement.
 */
export async function convergeEncode(params: {
	ffmpegBin: string;
	/** A PCM WAV already near the target (loudnorm pass 2 or a linear gain). */
	input: string;
	/** The encoded output path. */
	output: string;
	targetLufs: number;
	encodeArgs: readonly string[];
	workDir: string;
}): Promise<{ lufs: number; truePeakDbtp: number; ceilingDbfs: number }> {
	const { ffmpegBin, input, output, targetLufs, encodeArgs, workDir } = params;
	const limited = join(workDir, "converge-limited.wav");
	const limitRun = (makeupDb: number, out: string, ceilingLinear: number, encode: boolean) =>
		run(ffmpegBin, [
			"-y",
			"-i",
			input,
			"-af",
			`${makeupDb === 0 ? "" : `volume=${makeupDb.toFixed(2)}dB,`}alimiter=limit=${ceilingLinear.toFixed(4)}:attack=5:release=80:level=disabled`,
			...(encode ? encodeArgs : ["-c:a", "pcm_s16le"]),
			out,
		]);
	const measure = (file: string) =>
		run(ffmpegBin, [
			"-y",
			"-i",
			file,
			"-af",
			`loudnorm=I=${targetLufs}:TP=-1.5:LRA=11:print_format=json`,
			"-f",
			"null",
			"-",
		]).then((probe) => parseLoudnormMeasurements(probe.stderr));
	const convergeAt = async (ceilingLinear: number) => {
		let makeupDb = 0;
		for (let pass = 1; pass <= 4; pass += 1) {
			await limitRun(makeupDb, limited, ceilingLinear, false);
			const shortfall = targetLufs - (await measure(limited)).inputI;
			if (Math.abs(shortfall) <= 0.3) {
				break;
			}
			makeupDb += shortfall;
		}
		await limitRun(makeupDb, output, ceilingLinear, true);
	};
	let ceilingDbfs = LIMITER_CEILING_DBFS;
	await convergeAt(LIMITER_CEILING_LINEAR);
	let encoded = await measure(output);
	for (
		let round = 0;
		round < 2 &&
		(encoded.inputTp > MAX_TRUE_PEAK_DBTP ||
			Math.abs(encoded.inputI - targetLufs) > LUFS_TOLERANCE_LU);
		round += 1
	) {
		if (encoded.inputTp > MAX_TRUE_PEAK_DBTP) {
			ceilingDbfs = compensatedCeilingDbfs(ceilingDbfs, encoded.inputTp);
		}
		await convergeAt(10 ** (ceilingDbfs / 20));
		encoded = await measure(output);
	}
	return { lufs: encoded.inputI, truePeakDbtp: encoded.inputTp, ceilingDbfs };
}

/** One timing entry: a bookend or a story line, offsets in the mastered file. */
export type MasterTiming = {
	kind: "intro" | "line" | "outro";
	/** The 1-based script line (kind "line"); null for the bookends. */
	line: number | null;
	speaker: string;
	startS: number;
	endS: number;
};

export type MasterResult = {
	/** The ENCODED file's integrated loudness. */
	lufs: number;
	/** The ENCODED file's true peak. */
	truePeakDbtp: number;
	durationS: number;
	bytes: number;
	masterKey: string;
	/** sha256 (hex) of the mastered MP3 bytes — QA and publish bind to it. */
	masterDigest: string;
	timings: ReadonlyArray<MasterTiming>;
	/** The chain that produced these bytes. */
	chainVersion: number;
	/** The bookend audio this master used, bound to the approval it speaks. */
	bookends: {
		approvalDigest: string;
		intro: { segmentKey: string; textSha256: string };
		outro: { segmentKey: string; textSha256: string };
	};
};

type SpeechEntry = SegmentPlanEntry & { kind: "intro" | "line" | "outro" };

/**
 * The approved bookends AND their rendered audio for one chapter, or a
 * refusal naming the command that fixes it. Chain v6 masters every episode
 * with its bookends — a legacy manifest without them cannot be mastered.
 */
async function requireBookendAudio(
	io: PipelineIo,
	manifest: Manifest,
	chapterNumber: number,
): Promise<{
	approvalDigest: string;
	segments: Record<BookendKind, { segmentKey: string; textSha256: string }>;
}> {
	const lookup = await readApprovedBookends(io, manifest, chapterNumber);
	if (!lookup.ok) {
		throw new Error(
			`${lookup.reason}, then \`pnpm pipeline voice\` (chain v${MASTER_CHAIN_VERSION} masters every episode with its intro and outro)`,
		);
	}
	const segments = {} as Record<BookendKind, { segmentKey: string; textSha256: string }>;
	for (const kind of BOOKEND_KINDS) {
		const item = getItem(manifest, bookendVoiceItemKey(chapterNumber, kind));
		const expected = bookendTextDigest(lookup.bookends[kind]);
		if (
			item?.status !== "done" ||
			typeof item.output?.segmentKey !== "string" ||
			item.output.textSha256 !== expected
		) {
			throw new Error(
				`chapter ${chapterNumber}'s ${kind} audio is ${item?.status === "done" ? "from an older approval" : "missing"} — run \`pnpm pipeline voice ${manifest.storySlug} --lang ${manifest.lang} --chapter ${chapterNumber}\` (only the bookends render)`,
			);
		}
		segments[kind] = { segmentKey: item.output.segmentKey, textSha256: expected };
	}
	return { approvalDigest: lookup.bookends.digest, segments };
}

export async function runMaster(
	io: PipelineIo,
	manifest: Manifest,
	options: MasterOptions,
): Promise<MasterResult> {
	const ffmpegBin = options.ffmpegBin ?? "ffmpeg";
	const ffprobeBin = "ffprobe";
	const chapterNumber = options.chapterNumber;

	// The script (pauses) comes from the retained artifact — the same bytes
	// the script step retained (its manifest item carries the versioned key).
	const scriptItem = getItem(manifest, `script:ch${chapterNumber}`);
	const retainedKey = scriptItem?.output?.retainedKey
		? String(scriptItem.output.retainedKey)
		: `pipeline/${manifest.storySlug}/${manifest.lang}/script.ch${chapterNumber}.json`;
	const scriptContents = await io.privateStore.getText(retainedKey);
	const retained = JSON.parse(scriptContents) as {
		script: { lines: Array<{ speaker: string; pause_after_ms: number }> };
	};
	const plan = buildSegmentPlan(manifest, chapterNumber, retained.script);
	if (plan.length === 0) {
		throw new Error(
			`no voice segments for chapter ${chapterNumber} — run \`pnpm pipeline voice\` first`,
		);
	}
	// Chain v6 input: the bookend audio, bound to the current approval —
	// refuses loudly, naming the fix.
	const bookendAudio = await requireBookendAudio(io, manifest, chapterNumber);

	// The speech plan: intro, the story plan, outro — with natural pauses
	// around the bookends.
	const story = plan.map((entry, index) => ({
		...entry,
		kind: "line" as const,
		pauseAfterMs:
			index === plan.length - 1
				? Math.max(entry.pauseAfterMs, OUTRO_PAUSE_BEFORE_MS)
				: entry.pauseAfterMs,
	}));
	const bookendEntry = (kind: BookendKind, pauseAfterMs: number): SpeechEntry => ({
		kind,
		lineIndex: null,
		speaker: NARRATOR_CHARACTER,
		segmentKey: bookendAudio.segments[kind].segmentKey,
		pauseAfterMs,
		gainDb: 0,
	});
	const speechPlan: SpeechEntry[] = [
		bookendEntry("intro", INTRO_PAUSE_AFTER_MS),
		...story,
		bookendEntry("outro", 0),
	];

	// Resume is content-aware: the plan hash includes each segment's CONTENT
	// digest, not just its key. `--redo` re-renders into the SAME key, so a
	// key-only hash would mistake fresh audio for the cached master (found on
	// the first production title, 2026-11-30 — take 2 was never re-encoded).
	// The download below is cheap; the encode is what the skip protects.
	const workDir = await mkdtemp(join(tmpdir(), "fabaluna-master-"));
	try {
		// 1. Download segments, probe each, build the concat+gain filter.
		const localPaths: string[] = [];
		const durations: number[] = [];
		const contentDigests: string[] = [];
		for (const [index, entry] of speechPlan.entries()) {
			const bytes = await io.privateStore.get(entry.segmentKey);
			contentDigests.push(createHash("sha256").update(bytes).digest("hex"));
			const local = join(workDir, `seg-${String(index).padStart(4, "0")}.mp3`);
			await writeFile(local, bytes);
			localPaths.push(local);
			durations.push(await probeDurationSeconds(local, ffprobeBin));
		}

		const planHash = inputHash(
			speechPlan.map((entry) => `${entry.kind}:${entry.segmentKey}`).join("|"),
			JSON.stringify(options.gainDb ?? null),
			// Every segment's content — the bookends' included.
			contentDigests.join("|"),
			// The DSP inputs are render inputs too: changing the chain (its
			// version), the ceiling, the target or the bookend pauses must
			// re-encode, not serve a master from the old inputs.
			String(MASTER_CHAIN_VERSION),
			String(LIMITER_CEILING_DBFS),
			String(TARGET_LUFS),
			`${INTRO_PAUSE_AFTER_MS}|${OUTRO_PAUSE_BEFORE_MS}`,
		);
		const previous = getItem(manifest, `master:ch${chapterNumber}`);
		if (previous?.status === "done" && previous.inputHash === planHash && previous.output) {
			const output = previous.output as unknown as MasterResult;
			if (typeof output.masterDigest === "string" && output.masterDigest.length > 0) {
				return output;
			}
			// A master recorded before the digest binding: backfill the digest
			// of the stored object (no re-encode). QA recorded before the
			// binding cannot prove it heard these bytes — publish refuses it
			// until `qa` re-runs against the digest.
			const stored = await io.privateStore.get(output.masterKey);
			const backfilled: MasterResult = { ...output, masterDigest: sha256Hex(stored) };
			await writeManifest(
				io.state,
				upsertItem(manifest, `master:ch${chapterNumber}`, {
					status: "done",
					inputHash: planHash,
					output: backfilled as unknown as Record<string, unknown>,
				}),
			);
			return backfilled;
		}

		const filterParts: string[] = [];
		const concatInputs: string[] = [];
		let offsetS = 0;
		const timings: MasterTiming[] = [];
		for (const [index, entry] of speechPlan.entries()) {
			const gain = entry.gainDb + (options.gainDb ?? 0);
			filterParts.push(
				`[${index}:a]aresample=44100,aformat=channel_layouts=mono${gain !== 0 ? `,volume=${gain}dB` : ""}[a${index}]`,
			);
			concatInputs.push(`[a${index}]`);
			// Dialogue-mode story chunks carry no per-line timing (as in v5);
			// the bookends always do.
			if (entry.kind !== "line" || entry.lineIndex !== null) {
				timings.push({
					kind: entry.kind,
					line: entry.kind === "line" ? entry.lineIndex : null,
					speaker: entry.speaker,
					startS: Math.round(offsetS * 1000) / 1000,
					endS: Math.round((offsetS + durations[index]) * 1000) / 1000,
				});
			}
			offsetS += durations[index];
			if (entry.pauseAfterMs > 0) {
				const pauseS = entry.pauseAfterMs / 1000;
				filterParts.push(`anullsrc=r=44100:cl=mono:d=${pauseS.toFixed(3)}[s${index}]`);
				concatInputs.push(`[s${index}]`);
				offsetS += pauseS;
			}
		}
		// The 3-second tail fade rides the concat (BEFORE the loudnorm passes):
		// normalizing after the fade lets the two-pass measurement account for
		// it, so the final integrated loudness lands on target even for short
		// episodes where a post-normalize fade would drag the measurement down.
		const fadeStart = Math.max(0, offsetS - 3);
		const fade =
			offsetS > 3
				? `afade=t=out:st=${fadeStart.toFixed(3)}:d=3`
				: `apad=pad_dur=3,afade=t=out:st=${offsetS.toFixed(3)}:d=3`;
		filterParts.push(
			`${concatInputs.join("")}concat=n=${concatInputs.length}:v=0:a=1,${fade}[concat]`,
		);

		const intermediate = join(workDir, "intermediate.wav");
		await run(ffmpegBin, [
			"-y",
			...localPaths.flatMap((path) => ["-i", path]),
			"-filter_complex",
			filterParts.join(";"),
			"-map",
			"[concat]",
			"-c:a",
			"pcm_s16le",
			"-ar",
			"44100",
			"-ac",
			"1",
			intermediate,
		]);

		// 2. Loudnorm pass 1 on the SPEECH: measure.
		const pass1 = await run(ffmpegBin, [
			"-y",
			"-i",
			intermediate,
			"-af",
			"loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
			"-f",
			"null",
			"-",
		]);
		const measured = parseLoudnormMeasurements(pass1.stderr);

		// 3. Loudnorm pass 2 (linear where the signal's LRA allows), as a WAV
		//    intermediate — the converge below needs one more DSP stage.
		const normalized = join(workDir, "normalized.wav");
		await run(ffmpegBin, [
			"-y",
			"-i",
			intermediate,
			"-af",
			`loudnorm=I=${TARGET_LUFS}:TP=${PASS_2_TP_DBTP}:LRA=11:measured_I=${measured.inputI}:measured_TP=${measured.inputTp}:measured_LRA=${measured.inputLra}:measured_thresh=${measured.inputThresh}:offset=${measured.targetOffset}:linear=true,aresample=44100`,
			"-c:a",
			"pcm_s16le",
			normalized,
		]);

		// 4. Loudness centering UNDER the limiter (chain v5): apply makeup to
		//    the source, limit, MEASURE THE LIMITED result, fold the shortfall
		//    into the makeup, repeat. The final encode re-runs the converged
		//    (makeup, ceiling) pair — deterministic, so the MP3 inherits
		//    exactly the measured PCM.
		// 5. Encoded-artifact gate (chain v3, kept): measure the ENCODED
		//    master — the artifact QA judges. The encode regenerates true
		//    peaks ABOVE the PCM ceiling (+0.9 dB on Hansel and Gretel, +1.4 dB
		//    on Little Red Riding Hood). When a gate misses, compensate the
		//    ceiling (compensatedCeilingDbfs) and re-converge at it — from the
		//    source WAV, never from the MP3 (no double-encode generations).
		//    Bounded: two compensation rounds; a miss past them fails qa.
		const masteredPath = join(workDir, "master.mp3");
		const encoded = await convergeEncode({
			ffmpegBin,
			input: normalized,
			output: masteredPath,
			targetLufs: TARGET_LUFS,
			encodeArgs: MASTER_ARGS,
			workDir,
		});
		const durationS = await probeDurationSeconds(intermediate, ffprobeBin);

		const masteredBytes = new Uint8Array(await readFile(masteredPath));
		const bytes = masteredBytes.length;
		const masterKey = `pipeline/${manifest.storySlug}/${manifest.lang}/master/ch${chapterNumber}.mp3`;
		// The master key is a FIXED path per chapter, so the content digest is
		// what binds QA (and publish's asset version) to these exact bytes.
		const masterDigest = sha256Hex(masteredBytes);
		await io.privateStore.put(masterKey, masteredBytes, "audio/mpeg");

		const result: MasterResult = {
			// The ENCODED measurements (what a listener hears) — qa re-measures
			// the stored bytes independently against the same bars.
			lufs: encoded.lufs,
			truePeakDbtp: encoded.truePeakDbtp,
			durationS: Math.round(durationS * 1000) / 1000,
			bytes,
			masterKey,
			masterDigest,
			timings,
			chainVersion: MASTER_CHAIN_VERSION,
			bookends: {
				approvalDigest: bookendAudio.approvalDigest,
				intro: bookendAudio.segments.intro,
				outro: bookendAudio.segments.outro,
			},
		};
		// A re-encode invalidates the chapter's QA: the verdict was on the
		// previous bytes (audio-narration quality bar — the gate is on what a
		// listener hears). Publish also refuses a digest mismatch.
		const withoutQa = structuredClone(manifest);
		delete withoutQa.items[`qa:ch${chapterNumber}`];
		if (withoutQa.steps.qa) {
			withoutQa.steps.qa = { ...withoutQa.steps.qa, doneAt: null };
		}
		let updated = upsertItem(withoutQa, `master:ch${chapterNumber}`, {
			status: "done",
			inputHash: planHash,
			output: result as unknown as Record<string, unknown>,
		});
		updated = setStepState(updated, "master", { done: true });
		await writeManifest(io.state, updated);
		return result;
	} finally {
		await rm(workDir, { recursive: true, force: true });
	}
}
