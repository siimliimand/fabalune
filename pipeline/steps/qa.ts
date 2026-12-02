// The `qa` step (task 3.4): the automatic quality bar (audio-narration
// "Speech-to-text verification" + "Bedtime-safe loudness").
//
// 1. Scribe transcribes the MASTERED episode (not the segments — the gate
//    is on what a listener hears). The file is speech only: the bedtime
//    music is played by the player, never mixed in.
// 2. The transcript is normalized against the expected text — the approved
//    intro + the script + the approved outro: episode WER ≤ 2% AND zero
//    missing sentences; failures list the offending lines (and the
//    `bookend:intro` / `bookend:outro` items) so the owner knows exactly
//    what to regenerate (the spec's scenarios).
// 3. Loudness is re-measured on the mastered file — the gate is the
//    measurement, never the mastering intent (design decision 6).
// 4. Duration is re-checked against the master step's measurement.
//
// A failure keeps the episode out of `ready`: the qa item is marked failed
// and publish's audio-qa gate refuses it.

import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { priceRequest } from "../../src/lib/pipeline/pricing";
import {
	alignSentences,
	checkLoudness,
	LUFS_TOLERANCE_LU,
	MAX_TRUE_PEAK_DBTP,
	TARGET_LUFS,
	wordErrorRate,
} from "../../src/lib/pipeline/qa-metrics";
import type { PipelineIo } from "../context";
import { getElevenlabs } from "../context";
import { getItem, type Manifest, setStepState, upsertItem, writeManifest } from "../io/manifest";
import type { SpeechProvider } from "../providers/elevenlabs";
import { readApprovedBookends } from "./bookends";
import { MASTER_CHAIN_VERSION, sha256Hex } from "./master";
import { type BookendKind, bookendTextDigest } from "./voice";

const masterItemSchema = z.object({
	lufs: z.number(),
	truePeakDbtp: z.number(),
	durationS: z.number(),
	masterKey: z.string(),
	/** The master content digest (absent on masters from before the binding). */
	masterDigest: z.string().nullish(),
	/** Chain v6: the bookend text digests the master's audio speaks. */
	bookends: z
		.object({
			intro: z.object({ textSha256: z.string() }),
			outro: z.object({ textSha256: z.string() }),
		})
		.nullish(),
});

export type QaOptions = {
	chapterNumber: number;
	/** Tolerance overrides exist for tests only; production uses the spec's. */
	tolerance?: { maxWer?: number };
};

export type QaFailure = {
	kind: "wer" | "missing-sentences" | "loudness" | "duration";
	detail: string;
	/** The script lines to regenerate (the spec's "offending lines"). */
	lines?: number[];
	/** The bookends to regenerate (`pnpm pipeline voice … --redo-bookend`). */
	bookends?: BookendKind[];
};

export type QaResult = {
	passed: boolean;
	failures: QaFailure[];
	werRate: number;
	missingSentenceCount: number;
	measuredLufs: number | null;
	measuredTruePeakDbtp: number | null;
	durationS: number | null;
	costMicrosUsd: number | null;
};

/** ffprobe duration (same recipe as master). */
function probeDurationSeconds(file: string): Promise<number> {
	return new Promise((resolve, reject) => {
		execFile(
			"ffprobe",
			[
				"-v",
				"error",
				"-show_entries",
				"format=duration",
				"-of",
				"default=noprint_wrappers=1:nokey=1",
				file,
			],
			{ maxBuffer: 1024 * 1024 },
			(error, stdout) => {
				if (error) {
					reject(error);
				} else {
					resolve(Number.parseFloat(stdout.trim()));
				}
			},
		);
	});
}

/** Re-measure a finished file's loudness (loudnorm pass 1, json print). */
function measureLoudness(file: string): Promise<{ inputI: number; inputTp: number }> {
	return new Promise((resolve, reject) => {
		execFile(
			"ffmpeg",
			[
				"-y",
				"-i",
				file,
				"-af",
				"loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
				"-f",
				"null",
				"-",
			],
			{ maxBuffer: 4 * 1024 * 1024 },
			(error, _stdout, stderr) => {
				if (error && !stderr.includes("input_i")) {
					reject(new Error(`loudness measurement failed: ${stderr.slice(-400)}`));
					return;
				}
				const match = stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
				if (!match) {
					reject(new Error(`loudnorm produced no measurement JSON:\n${stderr.slice(-400)}`));
					return;
				}
				const parsed = JSON.parse(match[0]) as Record<string, string>;
				resolve({
					inputI: Number.parseFloat(parsed.input_i),
					inputTp: Number.parseFloat(parsed.input_tp),
				});
			},
		);
	});
}

/** Run the QA gate for one chapter's mastered audio. */
export async function runQa(
	io: PipelineIo,
	manifest: Manifest,
	options: QaOptions,
): Promise<QaResult> {
	const masterItem = getItem(manifest, `master:ch${options.chapterNumber}`);
	const masterParsed = masterItemSchema.safeParse(masterItem?.output ?? null);
	if (masterItem?.status !== "done" || !masterParsed.success) {
		throw new Error(
			`chapter ${options.chapterNumber} has no mastered audio — run \`pnpm pipeline master\` first`,
		);
	}
	const scriptItem = getItem(manifest, `script:ch${options.chapterNumber}`);
	if (scriptItem?.status !== "done") {
		throw new Error(
			`chapter ${options.chapterNumber} has no script state — run the script step first`,
		);
	}
	const retained = JSON.parse(
		await io.privateStore.getText(String(scriptItem.output?.retainedKey)),
	) as { script?: { lines: Array<{ text: string }> }; lines?: Array<{ text: string }> };
	const script = retained.script ?? retained;
	if (!Array.isArray(script.lines)) {
		throw new Error(
			`the retained script at ${String(scriptItem.output?.retainedKey)} has no lines`,
		);
	}

	// Chain v6: the bookends the master speaks.
	const masterBookends = masterParsed.data.bookends;
	if (!masterBookends) {
		throw new Error(
			`chapter ${options.chapterNumber}'s master predates the bookends (no intro/outro recorded) — re-run \`pnpm pipeline master\` (chain v${MASTER_CHAIN_VERSION}), then qa`,
		);
	}
	const bookendsLookup = await readApprovedBookends(io, manifest, options.chapterNumber);
	if (!bookendsLookup.ok) {
		throw new Error(bookendsLookup.reason);
	}
	const approved = bookendsLookup.bookends;
	if (
		masterBookends.intro.textSha256 !== bookendTextDigest(approved.intro) ||
		masterBookends.outro.textSha256 !== bookendTextDigest(approved.outro)
	) {
		throw new Error(
			`chapter ${options.chapterNumber}'s intro/outro approval changed since the master — re-run \`pnpm pipeline voice\` (only the bookends render) and \`pnpm pipeline master\`, then qa`,
		);
	}

	const provider: SpeechProvider = io.elevenlabs ?? getElevenlabs(io);
	const failures: QaFailure[] = [];
	// The expected text: intro + script + outro. The bookends take the
	// line numbers 0 and N+1 for the alignment, then map back to their items.
	const introLine = 0;
	const outroLine = script.lines.length + 1;
	const scriptLines = [
		{ line: introLine, text: approved.intro },
		...script.lines.map((line, index) => ({ line: index + 1, text: line.text })),
		{ line: outroLine, text: approved.outro },
	];
	const scriptText = scriptLines.map((line) => line.text).join(" ");

	// 1. Scribe on the mastered file.
	const workDir = await mkdtemp(join(tmpdir(), "fabaluna-qa-"));
	let transcript: string;
	let costMicrosUsd: number | null = null;
	try {
		const audio = await io.privateStore.get(masterParsed.data.masterKey);
		// QA binds to the bytes it actually heard: the stored object's digest
		// must equal the master step's record (a re-master under the same key
		// changes it), and the verdict records it for publish to compare.
		const heardDigest = sha256Hex(audio);
		if (!masterParsed.data.masterDigest) {
			throw new Error(
				`chapter ${options.chapterNumber}'s master predates the content-digest binding — re-run \`pnpm pipeline master\` (it backfills the digest without re-encoding), then qa`,
			);
		}
		if (masterParsed.data.masterDigest !== heardDigest) {
			throw new Error(
				`the stored master for chapter ${options.chapterNumber} does not match the master step's record (digest mismatch) — re-run \`pnpm pipeline master\`, then qa`,
			);
		}
		const local = join(workDir, "master.mp3");
		await writeFile(local, audio);
		const scribe = await provider.transcribe({ file: audio, languageCode: manifest.lang });
		transcript = scribe.text;
		// Cost: Scribe bills per second of audio; the manifest's duration decides.
		costMicrosUsd = priceRequest(
			"elevenlabs:scribe",
			`qa ch${options.chapterNumber}`,
			masterParsed.data.durationS,
		).costMicros;

		// 2a. Episode-level WER ≤ 2%.
		const wer = wordErrorRate(scriptText, transcript);
		const maxWer = options.tolerance?.maxWer ?? 0.02;
		if (wer.rate > maxWer) {
			failures.push({
				kind: "wer",
				detail: `word error rate ${(wer.rate * 100).toFixed(1)}% exceeds the ${(maxWer * 100).toFixed(0)}% tolerance (${wer.transcriptWords} transcript words vs ${wer.scriptWords} script words)`,
			});
		}

		// 2b. Zero missing sentences via word-level alignment: substitutions
		//     count in the WER gate above; only SKIPPED words flag a line.
		const { missing, edits } = alignSentences(scriptLines, transcript);
		if (missing.length > 0) {
			const lines = [
				...new Set(
					missing
						.map((entry) => entry.line)
						.filter((line) => line !== introLine && line !== outroLine),
				),
			];
			const bookends: BookendKind[] = [];
			if (missing.some((entry) => entry.line === introLine)) {
				bookends.push("intro");
			}
			if (missing.some((entry) => entry.line === outroLine)) {
				bookends.push("outro");
			}
			const items = [
				...bookends.map((kind) => `bookend:${kind}`),
				...lines.map((line) => `line ${line}`),
			];
			failures.push({
				kind: "missing-sentences",
				detail: `${missing.length} sentence(s) largely skipped in the audio (${items.join(", ")}), first: "${missing[0].sentence.slice(0, 80)}…"`,
				lines,
				...(bookends.length > 0 ? { bookends } : {}),
			});
		}

		// 3. Loudness re-measured on the MASTERED file.
		const loudness = await measureLoudness(local);
		const verdict = checkLoudness(loudness.inputI, loudness.inputTp);
		if (!verdict.ok) {
			failures.push({
				kind: "loudness",
				detail: `mastered audio fails the bedtime-safe bar: ${verdict.problems.join("; ")} (target ${TARGET_LUFS} ±${LUFS_TOLERANCE_LU} LU, TP ≤ ${MAX_TRUE_PEAK_DBTP} dBTP)`,
			});
		}

		// 4. Duration re-checked against the master measurement.
		const measuredDuration = await probeDurationSeconds(local);
		const drift = Math.abs(measuredDuration - masterParsed.data.durationS);
		if (drift > 1) {
			failures.push({
				kind: "duration",
				detail: `mastered duration ${measuredDuration.toFixed(2)} s drifted ${drift.toFixed(2)} s from the master measurement`,
			});
		}

		const passed = failures.length === 0;
		let updated = upsertItem(manifest, `qa:ch${options.chapterNumber}`, {
			status: passed ? "done" : "failed",
			inputHash: heardDigest,
			costMicrosUsd,
			output: {
				passed,
				failures,
				masterDigest: heardDigest,
				werRate: wer.rate,
				missingSentenceCount: missing.length,
				alignmentEdits: edits,
				// The FINAL measurement — publish writes this to audio_assets.
				finalLufs: loudness.inputI,
				finalTruePeakDbtp: loudness.inputTp,
				finalDurationS: measuredDuration,
				transcript,
			},
		});
		updated = setStepState(updated, "qa", {
			done: passed,
			blocked: passed ? undefined : failures.map((failure) => failure.detail).join(" | "),
		});
		await writeManifest(io.state, updated);
		return {
			passed,
			failures,
			werRate: wer.rate,
			missingSentenceCount: missing.length,
			measuredLufs: loudness.inputI,
			measuredTruePeakDbtp: loudness.inputTp,
			durationS: measuredDuration,
			costMicrosUsd,
		};
	} finally {
		await rm(workDir, { recursive: true, force: true });
	}
}
