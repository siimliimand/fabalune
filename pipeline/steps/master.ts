// The `master` step (task 3.3, §7.7's chain, design decision 6):
//   segments → concat with pause_after_ms silences (capped at 5 s) and
//   per-speaker gain → two-pass loudnorm (−16 LUFS, TP ≤ −1.5 dBTP) →
//   3-second tail fade-out → makeup+limiter FIXED-POINT centering
//   (chain v5: measured POST-limit) → MP3 CBR 96 kbps mono 44.1 kHz,
//   MEASURED AS ENCODED (chain v3) → compensated-ceiling re-converge when
//   the codec's true-peak overshoot crosses the bar.
//
// The MEASUREMENT is the gate: the second loudnorm pass's measured values
// and the ffprobe duration are parsed into the state manifest; `qa` (3.4)
// re-measures the mastered file and compares against the same tolerances.
//
// Line offsets (audio-narration "Timings") fall out of the concat prep:
// every segment is probed, so the manifest records each line's start/end
// in the mastered file for read-along highlighting later.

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
 * measured −17.2 LUFS under v4).
 */
export const MASTER_CHAIN_VERSION = 5;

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
function run(bin: string, args: readonly string[]): Promise<{ stdout: string; stderr: string }> {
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

async function probeDurationSeconds(file: string, ffprobeBin: string): Promise<number> {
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
function parseLoudnormMeasurements(log: string): {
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
			`the intermediate audio measures ${parsed.input_i} LUFS — it is silent. A silent master is a generation bug: check the voice segments (fix with \`pnpm pipeline voice --redo all\`).`,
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

export type MasterResult = {
	lufs: number;
	truePeakDbtp: number;
	durationS: number;
	bytes: number;
	masterKey: string;
	/** sha256 (hex) of the mastered MP3 bytes — QA and publish bind to it. */
	masterDigest: string;
	timings: ReadonlyArray<{ line: number; speaker: string; startS: number; endS: number }>;
};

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
		for (const [index, entry] of plan.entries()) {
			const bytes = await io.privateStore.get(entry.segmentKey);
			contentDigests.push(createHash("sha256").update(bytes).digest("hex"));
			const local = join(workDir, `seg-${String(index).padStart(4, "0")}.mp3`);
			await writeFile(local, bytes);
			localPaths.push(local);
			durations.push(await probeDurationSeconds(local, ffprobeBin));
		}

		const planHash = inputHash(
			plan.map((entry) => entry.segmentKey).join("|"),
			JSON.stringify(options.gainDb ?? null),
			contentDigests.join("|"),
			// The DSP inputs are render inputs too: changing the chain (its
			// version), the ceiling or the target must re-encode, not serve a
			// master from the old chain.
			String(MASTER_CHAIN_VERSION),
			String(LIMITER_CEILING_DBFS),
			String(TARGET_LUFS),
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
		const timings: Array<{ line: number; speaker: string; startS: number; endS: number }> = [];
		for (const [index, entry] of plan.entries()) {
			const gain = entry.gainDb + (options.gainDb ?? 0);
			filterParts.push(
				`[${index}:a]aresample=44100,aformat=channel_layouts=mono${gain !== 0 ? `,volume=${gain}dB` : ""}[a${index}]`,
			);
			concatInputs.push(`[a${index}]`);
			if (entry.lineIndex !== null) {
				timings.push({
					line: entry.lineIndex,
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
		const concatArgs = [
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
		];
		await run(ffmpegBin, concatArgs);
		const durationS = await probeDurationSeconds(intermediate, ffprobeBin);

		// 2. Loudnorm pass 1: measure.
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
		//    intermediate — the peaky-dialogue chain below needs one more DSP
		//    stage before the published encode.
		const normalized = join(workDir, "normalized.wav");
		await run(ffmpegBin, [
			"-y",
			"-i",
			intermediate,
			"-af",
			`loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${measured.inputI}:measured_TP=${measured.inputTp}:measured_LRA=${measured.inputLra}:measured_thresh=${measured.inputThresh}:offset=${measured.targetOffset}:linear=true,aresample=44100`,
			"-c:a",
			"pcm_s16le",
			normalized,
		]);

		// 4. Loudness centering UNDER the limiter (chain v5, 2026-12-01):
		//    the pre-v5 converge measured PRE-limit and could not see how
		//    much loudness the limiting itself removes — negligible at the
		//    shallow default ceiling (−2.5, Hansel and Gretel), ~1.2 LU at
		//    a deep compensated one (v4 measured −17.2 LUFS on Little Red
		//    Riding Hood). Fixed point: apply makeup to the source, limit,
		//    MEASURE THE LIMITED result, fold the shortfall into the
		//    makeup, repeat. The final encode re-runs the converged
		//    (makeup, ceiling) pair — deterministic, so the MP3 inherits
		//    exactly the measured PCM.
		// 5. Encoded-artifact gate (chain v3, kept): measure the ENCODED
		//    master — the artifact QA judges. The encode regenerates true
		//    peaks ABOVE the PCM ceiling (measured +0.9 dB on Hansel and
		//    Gretel, +1.4 dB on Little Red Riding Hood — which landed
		//    −1.08 dBTP and failed QA). When a gate misses, compensate the
		//    ceiling (compensatedCeilingDbfs) and re-converge at it — from
		//    the source WAV, never from the MP3 (no double-encode
		//    generations). Bounded: two compensation rounds; a miss past
		//    them fails qa loudly and honestly.
		const limited = join(workDir, "limited.wav");
		const masteredPath = join(workDir, "master.mp3");
		const limitRun = (
			input: string,
			makeupDb: number,
			output: string,
			mp3: boolean,
			ceilingLinear: number = LIMITER_CEILING_LINEAR,
		) =>
			run(ffmpegBin, [
				"-y",
				"-i",
				input,
				"-af",
				`${makeupDb === 0 ? "" : `volume=${makeupDb.toFixed(2)}dB,`}alimiter=limit=${ceilingLinear.toFixed(4)}:attack=5:release=80:level=disabled`,
				...(mp3 ? MASTER_ARGS : ["-c:a", "pcm_s16le"]),
				output,
			]);
		const measureFile = (input: string) =>
			run(ffmpegBin, [
				"-y",
				"-i",
				input,
				"-af",
				"loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
				"-f",
				"null",
				"-",
			]).then((probe) => parseLoudnormMeasurements(probe.stderr));
		const measureRun = (input: string) => measureFile(input).then((m) => m.inputI);

		/** Converge makeup+ceiling on the LIMITED loudness, then encode. */
		const convergeAndEncode = async (ceilingLinear: number) => {
			let makeupDb = 0;
			for (let pass = 1; pass <= 4; pass += 1) {
				await limitRun(normalized, makeupDb, limited, false, ceilingLinear);
				const measuredI = await measureRun(limited);
				const shortfall = TARGET_LUFS - measuredI;
				if (Math.abs(shortfall) <= 0.3) {
					break;
				}
				makeupDb += shortfall;
			}
			await limitRun(normalized, makeupDb, masteredPath, true, ceilingLinear);
		};

		await convergeAndEncode(LIMITER_CEILING_LINEAR);
		let encoded = await measureFile(masteredPath);
		let ceilingDbfs = LIMITER_CEILING_DBFS;
		for (
			let round = 0;
			round < 2 &&
			(encoded.inputTp > MAX_TRUE_PEAK_DBTP ||
				Math.abs(encoded.inputI - TARGET_LUFS) > LUFS_TOLERANCE_LU);
			round += 1
		) {
			if (encoded.inputTp > MAX_TRUE_PEAK_DBTP) {
				ceilingDbfs = compensatedCeilingDbfs(ceilingDbfs, encoded.inputTp);
			}
			await convergeAndEncode(10 ** (ceilingDbfs / 20));
			encoded = await measureFile(masteredPath);
		}

		const masteredBytes = new Uint8Array(await readFile(masteredPath));
		const bytes = masteredBytes.length;
		const masterKey = `pipeline/${manifest.storySlug}/${manifest.lang}/master/ch${chapterNumber}.mp3`;
		// The master key is a FIXED path per chapter, so the content digest is
		// what binds QA (and publish's asset version) to these exact bytes.
		const masterDigest = sha256Hex(masteredBytes);
		await io.privateStore.put(masterKey, masteredBytes, "audio/mpeg");

		const result: MasterResult = {
			// The MEASUREMENT is what qa re-checks — the two-pass target lands
			// on -16 LUFS / -1.5 dBTP; we record the pass-1 measurement (the
			// input's true values) and let qa re-measure the output file.
			lufs: measured.inputI,
			truePeakDbtp: measured.inputTp,
			durationS: Math.round(durationS * 1000) / 1000,
			bytes,
			masterKey,
			masterDigest,
			timings,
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
