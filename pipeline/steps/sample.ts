// The `sample` step (add-voice-sample tasks 2.1–2.3, design decision 5): cut a
// 30–45 s excerpt from an approved, published episode, measure it against the
// episode bar, upload it to the PUBLIC bucket and record a `draft` row; then,
// after a human has listened, `approve` flips it to `live` and retires the
// language's previous live sample in the same batch.
//
//   cut     asset must be ready + narration-approved, the story master and the
//           language version `published` (so a German sample can only come
//           from a version the native reviewer already signed off) →
//           window (proposed from the recorded speaker timings, or explicit
//           offsets snapped to segment boundaries) → ffmpeg cut + 0.2 s
//           fades → MP3 96k mono → measured AS ENCODED → upload → draft row.
//   approve a named person records the approval → retire + live in ONE batch
//           (the partial unique index would reject the live row if the retire
//           did not run first) → the home page cache is purged.
//
// A sample is never an `audio_assets` row (design decision 1): it cannot leak
// into feeds or the gate metrics.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { voiceSampleR2Key } from "../../src/lib/audio/r2-key";
import { catalogTags } from "../../src/lib/cache-tags";
import { checkLoudness } from "../../src/lib/pipeline/qa-metrics";
import { newUlid } from "../../src/lib/ulid";
import type { PipelineIo } from "../context";
import { revalidate } from "../io/revalidate";
import {
	MASTER_ARGS,
	type MasterTiming,
	parseLoudnormMeasurements,
	probeDurationSeconds,
	run,
} from "./master";

/** The excerpt length the home page promises ("40 seconds"). */
export const SAMPLE_MIN_MS = 30_000;
export const SAMPLE_MAX_MS = 45_000;
/** The short equal fade at both ends of the cut. */
const FADE_S = 0.2;

const timingEntrySchema = z.object({
	kind: z.enum(["intro", "line", "outro"]),
	line: z.number().nullable(),
	speaker: z.string().min(1),
	startS: z.number().finite().nonnegative(),
	endS: z.number().finite().nonnegative(),
});

/**
 * `audio_assets.timings_json` is `{ lines: MasterTiming[], truePeakDbtp }`
 * (publish.ts). Extract and validate the entries; garbage throws.
 */
export function parseTimings(raw: string): MasterTiming[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new Error("the asset's timings_json is not valid JSON");
	}
	const result = z.object({ lines: z.array(timingEntrySchema) }).safeParse(parsed);
	if (!result.success) {
		throw new Error(`the asset's timings_json is malformed: ${result.error.message}`);
	}
	for (const entry of result.data.lines) {
		if (entry.endS <= entry.startS) {
			throw new Error(
				`the asset's timings_json has an entry that ends before it starts (${entry.startS}–${entry.endS} s)`,
			);
		}
	}
	return result.data.lines;
}

const toMs = (seconds: number) => Math.round(seconds * 1000);

/**
 * Propose the 30–45 s window with the most speaker changes. Candidates start
 * on some entry's start and end on a later (or the same) entry's end; the
 * score counts adjacent entries inside the window whose speaker differs;
 * highest wins, a tie goes to the earliest window. Pure.
 *
 * Dialogue-mode masters record only the bookends (the story body is ONE
 * continuous performance — the live catalog's shape), so no
 * boundary-to-boundary window may exist. When `fallbackBody` carries the
 * story body's range, the proposal falls back to three evenly spaced
 * windows inside it (`pick` 1/2/3, default the middle): the operator
 * listens to the candidate and confirms by ear that it begins and ends on
 * whole sentences — the same human-ear decision the design already places
 * before every approval. `kind` says which mechanism chose the window.
 */
export function proposeSampleWindow(
	timings: readonly MasterTiming[],
	options: {
		minMs?: number;
		maxMs?: number;
		pick?: number;
		fallbackBody?: { startMs: number; endMs: number } | null;
	} = {},
): { startMs: number; endMs: number; speakerChanges: number; kind: "boundaries" | "body" } {
	const minMs = options.minMs ?? SAMPLE_MIN_MS;
	const maxMs = options.maxMs ?? SAMPLE_MAX_MS;
	let best: { startMs: number; endMs: number; speakerChanges: number } | null = null;
	for (let i = 0; i < timings.length; i += 1) {
		const startMs = toMs(timings[i].startS);
		let changes = 0;
		for (let j = i; j < timings.length; j += 1) {
			if (j > i && timings[j].speaker !== timings[j - 1].speaker) {
				changes += 1;
			}
			const endMs = toMs(timings[j].endS);
			const duration = endMs - startMs;
			if (duration > maxMs) {
				break;
			}
			if (duration >= minMs && (best === null || changes > best.speakerChanges)) {
				best = { startMs, endMs, speakerChanges: changes };
			}
		}
	}
	if (best) {
		return { ...best, kind: "boundaries" };
	}
	const body = options.fallbackBody ?? null;
	if (body === null) {
		throw new Error(
			`no ${SAMPLE_MIN_MS / 1000}–${SAMPLE_MAX_MS / 1000} s window starts and ends on segment boundaries in this episode's timings — listen to the episode and pass --start/--end (milliseconds)`,
		);
	}
	const span = body.endMs - body.startMs;
	if (span < minMs) {
		throw new Error(
			`the story body (${Math.round(span / 1000)} s) is shorter than the ${minMs / 1000} s minimum — this episode cannot supply a sample`,
		);
	}
	const winMs = Math.min(maxMs, Math.max(minMs, Math.round(span / 3)));
	const anchors = [0.15, 0.5, 0.85];
	const pickIndex = Math.min(Math.max(options.pick ?? 2, 1), 3) - 1;
	const anchor = anchors[pickIndex];
	const startMs = Math.round(body.startMs + span * anchor - winMs / 2);
	const clamped = Math.min(Math.max(startMs, body.startMs), body.endMs - winMs);
	return { startMs: clamped, endMs: clamped + winMs, speakerChanges: 0, kind: "body" };
}

/**
 * Explicit offsets: a window that is ALREADY 30–45 s and lies inside the
 * story body stands as requested (`inSegment: false` — the operator chose
 * the passage and confirms its sentence boundaries by ear; dialogue-mode
 * timings record no story-internal segments to snap to). Otherwise the
 * offsets snap to segment boundaries (start → the latest entry start at or
 * before it; end → the earliest entry end at or after it) and the 30–45 s
 * length is enforced AFTER snapping: a sample never cuts mid-segment where
 * segments are recorded.
 */
export function snapSampleWindow(
	timings: readonly MasterTiming[],
	requestedStartMs: number,
	requestedEndMs: number,
	options: {
		minMs?: number;
		maxMs?: number;
		fallbackBody?: { startMs: number; endMs: number } | null;
	} = {},
): { startMs: number; endMs: number; inSegment: boolean } {
	const minMs = options.minMs ?? SAMPLE_MIN_MS;
	const maxMs = options.maxMs ?? SAMPLE_MAX_MS;
	const requested = requestedEndMs - requestedStartMs;
	const body = options.fallbackBody ?? null;
	const insideBody =
		body !== null && requestedStartMs >= body.startMs && requestedEndMs <= body.endMs;
	if (requested >= minMs && requested <= maxMs && insideBody) {
		return { startMs: requestedStartMs, endMs: requestedEndMs, inSegment: false };
	}
	const starts = timings.map((entry) => toMs(entry.startS)).filter((ms) => ms <= requestedStartMs);
	const ends = timings.map((entry) => toMs(entry.endS)).filter((ms) => ms >= requestedEndMs);
	if (starts.length === 0 || ends.length === 0) {
		throw new Error(
			`--start/--end ${requestedStartMs}–${requestedEndMs} ms fall outside the episode's recorded segments`,
		);
	}
	const startMs = Math.max(...starts);
	const endMs = Math.min(...ends);
	const duration = endMs - startMs;
	if (duration < SAMPLE_MIN_MS || duration > SAMPLE_MAX_MS) {
		throw new Error(
			`the window ${requestedStartMs}–${requestedEndMs} ms snaps to ${startMs}–${endMs} ms (${(duration / 1000).toFixed(1)} s) — it must be ${SAMPLE_MIN_MS / 1000}–${SAMPLE_MAX_MS / 1000} s on segment boundaries`,
		);
	}
	return { startMs, endMs, inSegment: true };
}

export type SampleCutOptions = {
	lang: string;
	assetId: string;
	startMs?: number | null;
	endMs?: number | null;
	/** Which of the three evenly spaced body candidates (dialogue masters). */
	pick?: number;
	/** Executable override for tests (defaults to "ffmpeg"). */
	ffmpegBin?: string;
	/** Executable override for tests (defaults to "ffprobe"). */
	ffprobeBin?: string;
};

export type SampleCutResult = {
	id: string;
	r2Key: string;
	startMs: number;
	endMs: number;
	durationS: number;
	lufs: number;
	truePeakDbtp: number;
	bytes: number;
	/** How the window was chosen: recorded segment boundaries, or a body candidate. */
	windowKind: "boundaries" | "body";
};

const sourceRowSchema = z.object({
	asset_status: z.string(),
	r2_key: z.string(),
	timings_json: z.string().nullable(),
	approved_by: z.string().nullable(),
	approved_at: z.number().nullable(),
	chapter_lang: z.string(),
	story_status: z.string(),
	version_status: z.string().nullable(),
	duration_s: z.number(),
});

/**
 * The story body inside the recorded bookends: after the last intro's end,
 * before the first outro's start (±1 s of breathing room), else the whole
 * asset. The fallback window pool for dialogue masters — whose story body
 * carries no recorded segments (the live catalog's shape).
 */
export function storyBodyMs(
	timings: readonly MasterTiming[],
	durationS: number,
): { startMs: number; endMs: number } {
	const MARGIN_MS = 1000;
	const introEnds = timings
		.filter((entry) => entry.kind === "intro")
		.map((entry) => toMs(entry.endS));
	const outroStarts = timings
		.filter((entry) => entry.kind === "outro")
		.map((entry) => toMs(entry.startS));
	const durationMs = Math.round(durationS * 1000);
	return {
		startMs: Math.min(
			introEnds.length > 0 ? Math.max(...introEnds) + MARGIN_MS : MARGIN_MS,
			durationMs,
		),
		endMs: Math.max(
			outroStarts.length > 0 ? Math.min(...outroStarts) - MARGIN_MS : durationMs - MARGIN_MS,
			0,
		),
	};
}

/** Refuse anything but an approved narration of a published version. */
async function requireSource(io: PipelineIo, options: SampleCutOptions) {
	const rows = await io.d1.rows(
		{
			sql: `SELECT a.status AS asset_status, a.r2_key, a.timings_json, a.approved_by, a.approved_at,
				ci.lang AS chapter_lang, s.status AS story_status, si.status AS version_status,
				a.duration_s AS duration_s
				FROM audio_assets a
				JOIN chapter_i18n ci ON ci.id = a.chapter_i18n_id
				JOIN chapters c ON c.id = ci.chapter_id
				JOIN stories s ON s.id = c.story_id
				LEFT JOIN story_i18n si ON si.story_id = s.id AND si.lang = ?
				WHERE a.id = ?`,
			params: [options.lang, options.assetId],
		},
		sourceRowSchema,
	);
	const row = rows[0];
	if (!row) {
		throw new Error(`audio asset ${options.assetId} not found`);
	}
	if (row.asset_status !== "ready") {
		throw new Error(
			`audio asset ${options.assetId} is "${row.asset_status}", not ready — a sample is cut only from a live episode`,
		);
	}
	if (!row.approved_by || row.approved_at === null) {
		throw new Error(
			`audio asset ${options.assetId} has no recorded narration approval — a sample is cut only from an approved narration`,
		);
	}
	if (row.chapter_lang !== options.lang) {
		throw new Error(
			`audio asset ${options.assetId} is a ${row.chapter_lang} narration, not ${options.lang}`,
		);
	}
	if (row.story_status !== "published") {
		throw new Error(
			`the story of asset ${options.assetId} is "${row.story_status}", not published`,
		);
	}
	if (row.version_status !== "published") {
		throw new Error(
			`the ${options.lang} version of that story is "${row.version_status ?? "missing"}" — only a published (reviewed) version can supply a sample, not a draft or beta`,
		);
	}
	if (!row.timings_json) {
		throw new Error(
			`audio asset ${options.assetId} has no recorded timings, so no segment boundaries to cut on — re-publish the episode`,
		);
	}
	return row;
}

export async function runSampleCut(
	io: PipelineIo,
	options: SampleCutOptions,
): Promise<SampleCutResult> {
	const ffmpegBin = options.ffmpegBin ?? "ffmpeg";
	const ffprobeBin = options.ffprobeBin ?? "ffprobe";
	const source = await requireSource(io, options);
	const timings = parseTimings(source.timings_json ?? "");

	const explicit = options.startMs != null || options.endMs != null;
	const body = storyBodyMs(timings, source.duration_s);
	let window: { startMs: number; endMs: number };
	let windowKind: "boundaries" | "body" = "boundaries";
	if (explicit) {
		if (options.startMs == null || options.endMs == null) {
			throw new Error("pass --start and --end together (milliseconds), or neither");
		}
		const snapped = snapSampleWindow(timings, options.startMs, options.endMs, {
			fallbackBody: body,
		});
		window = { startMs: snapped.startMs, endMs: snapped.endMs };
		windowKind = snapped.inSegment ? "boundaries" : "body";
	} else {
		const proposal = proposeSampleWindow(timings, { pick: options.pick, fallbackBody: body });
		window = { startMs: proposal.startMs, endMs: proposal.endMs };
		windowKind = proposal.kind;
	}
	if (windowKind === "body") {
		console.warn(
			"sample: the episode's timings record no story-internal segment boundaries (a dialogue master) — the window sits inside one continuous performance. LISTEN to the cut and confirm it begins and ends on whole sentences, and that more than one voice of the cast is audible, BEFORE approving.",
		);
	}

	// Canonical uppercase ULID — the same id shape every table uses
	// (add-content-model decision 12); voiceSampleKeySchema accepts the
	// ULID segment exactly so the key can carry it unchanged.
	const id = newUlid(Date.now());
	const r2Key = voiceSampleR2Key(options.lang, id);
	const durationMs = window.endMs - window.startMs;
	const durationSeconds = durationMs / 1000;

	const workDir = await mkdtemp(join(tmpdir(), "fabaluna-sample-"));
	try {
		const sourcePath = join(workDir, "source.mp3");
		await writeFile(sourcePath, await io.publicStore.get(source.r2_key));
		const outPath = join(workDir, "sample.mp3");
		await run(ffmpegBin, [
			"-y",
			// Fast input seek, then an EXACT output duration (-t). -to after an
			// input seek is ambiguous across ffmpeg versions (timestamps reset
			// at the seek), so the cut is never expressed with it.
			"-ss",
			(window.startMs / 1000).toFixed(3),
			"-i",
			sourcePath,
			"-t",
			durationSeconds.toFixed(3),
			"-af",
			`afade=t=in:d=${FADE_S},afade=t=out:st=${(durationSeconds - FADE_S).toFixed(3)}:d=${FADE_S}`,
			...MASTER_ARGS,
			outPath,
		]);

		// The gate is the MEASUREMENT of the encoded file, as for an episode.
		const probe = await run(ffmpegBin, [
			"-y",
			"-i",
			outPath,
			"-af",
			"loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
			"-f",
			"null",
			"-",
		]);
		const measured = parseLoudnormMeasurements(
			probe.stderr,
			"the excerpt is silent — pick another window",
		);
		const verdict = checkLoudness(measured.inputI, measured.inputTp);
		if (!verdict.ok) {
			throw new Error(
				`the cut measures ${measured.inputI.toFixed(1)} LUFS / ${measured.inputTp.toFixed(2)} dBTP — ${verdict.problems.join("; ")}. Nothing was uploaded; pick another window with --start/--end.`,
			);
		}

		const probed = await probeDurationSeconds(outPath, ffprobeBin);
		if (Math.abs(probed - durationSeconds) > 1) {
			console.warn(
				`sample: the encoded file is ${probed.toFixed(1)} s but the window is ${durationSeconds.toFixed(1)} s — listen carefully before approving`,
			);
		}

		const bytes = new Uint8Array(await readFile(outPath));
		await io.publicStore.put(r2Key, bytes, "audio/mpeg");
		await io.d1.execute([
			{
				sql: `INSERT INTO voice_samples
					(id, lang, source_audio_asset_id, start_ms, end_ms, r2_key, bytes, duration_s, lufs, status, approved_by, approved_at, created_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', NULL, NULL, ?)`,
				params: [
					id,
					options.lang,
					options.assetId,
					window.startMs,
					window.endMs,
					r2Key,
					bytes.length,
					Math.round(durationSeconds),
					measured.inputI,
					Date.now(),
				],
			},
		]);
		return {
			id,
			r2Key,
			startMs: window.startMs,
			endMs: window.endMs,
			durationS: Math.round(durationSeconds),
			lufs: measured.inputI,
			truePeakDbtp: measured.inputTp,
			bytes: bytes.length,
			windowKind,
		};
	} finally {
		await rm(workDir, { recursive: true, force: true });
	}
}

export type SampleApproveOptions = {
	id: string;
	approvedBy: string;
	/** Injectable for tests; the real cache purge by default. */
	revalidateFn?: typeof revalidate;
};

const sampleRowSchema = z.object({ lang: z.string(), status: z.string() });

export async function runSampleApprove(
	io: PipelineIo,
	options: SampleApproveOptions,
): Promise<{ id: string; lang: string; retiredPrevious: boolean }> {
	const approvedBy = options.approvedBy.trim();
	if (!approvedBy) {
		throw new Error("approve needs the name of the person who listened (--by <name>)");
	}
	const rows = await io.d1.rows(
		{ sql: "SELECT lang, status FROM voice_samples WHERE id = ?", params: [options.id] },
		sampleRowSchema,
	);
	const row = rows[0];
	if (!row) {
		throw new Error(`voice sample ${options.id} not found`);
	}
	if (row.status !== "draft") {
		throw new Error(
			`voice sample ${options.id} is "${row.status}", not a draft — ${row.status === "live" ? "it is already live" : "a retired sample needs a fresh `sample cut`"}`,
		);
	}

	// Order matters: the partial unique index allows one live row per lang.
	const results = await io.d1.execute([
		{
			sql: "UPDATE voice_samples SET status = 'retired' WHERE lang = ? AND status = 'live'",
			params: [row.lang],
		},
		{
			sql: "UPDATE voice_samples SET status = 'live', approved_by = ?, approved_at = ? WHERE id = ?",
			params: [approvedBy, Date.now(), options.id],
		},
	]);

	await (options.revalidateFn ?? revalidate)(
		{
			siteOrigin: io.config.resolved.siteOrigin,
			revalidateToken: io.config.resolved.revalidateToken,
		},
		{ tags: catalogTags(row.lang), paths: [`/${row.lang}`] },
	);
	return {
		id: options.id,
		lang: row.lang,
		retiredPrevious: (results[0]?.meta?.changes ?? 0) > 0,
	};
}
