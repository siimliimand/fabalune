// `pnpm pipeline music` (add-audio-bookends; owner decision 2026-12-02): the
// one-time preparation of the shared bedtime track. The player plays it
// after an episode, looped, for a parent-chosen length — the pipeline makes
// it loop seamlessly, normalizes it, publishes it, and records its licence:
//
//   source T (duration D) → loop = T[c..D] whose last c seconds are
//   crossfaded (equal power) with T[0..c] — so loop end → loop start is
//   musically continuous → linear gain to targetLufs → makeup + limiter
//   converge and ONE encode (MP3 CBR 128 kbps stereo 44.1 kHz), measured
//   AS ENCODED, re-encoded at a compensated ceiling when the codec's
//   true-peak overshoot crosses −1.5 dBTP (the master's helpers) →
//   PUBLIC bucket music/bedtime-v<version>.mp3, the original in the PRIVATE
//   bucket music/source/bedtime-v<version>.<ext> →
//   pipeline/music/bedtime.json (provenance) + src/lib/player/bedtime-music.json
//   (what the site reads).
//
// Everything is validated BEFORE any upload; `dryRun` builds and measures
// the loop but uploads and writes nothing. The same source with the same
// settings is a no-op (same version, nothing uploaded).

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
	type BedtimeMusicSite,
	MUSIC_ID,
	MUSIC_MIN_SOURCE_S,
	type MusicConfig,
	musicConfigSchema,
	musicContentType,
	musicExtension,
	musicInputSchema,
	musicPublicKey,
	musicSourceKey,
	siteRecord,
} from "../../src/lib/pipeline/music";
import { MAX_TRUE_PEAK_DBTP, MUSIC_MAX_LUFS } from "../../src/lib/pipeline/qa-metrics";
import type { PipelineIo } from "../context";
import {
	convergeEncode,
	parseLoudnormMeasurements,
	probeDurationSeconds,
	run,
} from "../steps/master";
import { uploadPublished } from "../steps/publish";

const PIPELINE_DIR = join(import.meta.dirname, "..");

/** The tracked provenance file. */
export const MUSIC_CONFIG_FILE = join(PIPELINE_DIR, "music", "bedtime.json");

/** The site-readable track record. */
export const MUSIC_SITE_FILE = join(
	PIPELINE_DIR,
	"..",
	"src",
	"lib",
	"player",
	"bedtime-music.json",
);

/** The published loop format: MP3 CBR 128 kbps stereo 44.1 kHz. */
export const MUSIC_ARGS = [
	"-c:a",
	"libmp3lame",
	"-b:a",
	"128k",
	"-ar",
	"44100",
	"-ac",
	"2",
] as const;

function sha256Hex(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

/** The current provenance record, or null when no track is prepared yet. */
export async function readMusicConfig(
	file: string = MUSIC_CONFIG_FILE,
): Promise<MusicConfig | null> {
	if (!existsSync(file)) {
		return null;
	}
	const parsed = musicConfigSchema.safeParse(JSON.parse(await readFile(file, "utf8")));
	if (!parsed.success) {
		throw new Error(
			`${file} is invalid (${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}) — re-run \`pnpm pipeline music --file …\``,
		);
	}
	return parsed.data;
}

/**
 * Build the seamless loop (PCM WAV, stereo 44.1 kHz): T[c..D] with its last
 * c seconds crossfaded into T[0..c] — `acrossfade` overlaps the end of the
 * first input with the start of the second, and quarter-sine curves on both
 * sides make it equal-power (cos² + sin² = 1). Length D − c.
 */
export async function buildLoop(params: {
	ffmpegBin: string;
	input: string;
	output: string;
	crossfadeS: number;
}): Promise<void> {
	const c = params.crossfadeS.toFixed(3);
	// The same source twice (body and head): an asplit with a trimmed branch
	// stalls acrossfade, which waits for the first input's end.
	const shape = "aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo";
	await run(params.ffmpegBin, [
		"-y",
		"-i",
		params.input,
		"-i",
		params.input,
		"-filter_complex",
		`[0:a]${shape},atrim=start=${c},asetpts=PTS-STARTPTS[body];[1:a]${shape},atrim=end=${c},asetpts=PTS-STARTPTS[head];[body][head]acrossfade=d=${c}:c1=qsin:c2=qsin[out]`,
		"-map",
		"[out]",
		"-c:a",
		"pcm_s16le",
		"-ar",
		"44100",
		"-ac",
		"2",
		params.output,
	]);
}

export type PrepareMusicOptions = {
	/** Local path of the source audio. */
	file: string;
	/** Where the track came from (URL, shop or artist). Required. */
	source: string;
	/** The licence; must permit commercial use and podcast distribution. Required. */
	licence: string;
	licenceUrl?: string | null;
	attribution?: string | null;
	settings?: { crossfadeS?: number; targetLufs?: number };
	/** Build and measure only: no upload, no file written. */
	dryRun?: boolean;
	/** Path overrides (tests). */
	configFile?: string;
	siteFile?: string;
	ffmpegBin?: string;
	ffprobeBin?: string;
};

export type PrepareMusicResult = {
	config: MusicConfig;
	site: BedtimeMusicSite;
	/** True when the loop was uploaded to THIS environment (a new version, or a recorded version missing here). */
	uploaded: boolean;
	unchanged: boolean;
};

export async function prepareMusic(
	io: PipelineIo,
	options: PrepareMusicOptions,
): Promise<PrepareMusicResult> {
	const configFile = options.configFile ?? MUSIC_CONFIG_FILE;
	const siteFile = options.siteFile ?? MUSIC_SITE_FILE;
	const ffmpegBin = options.ffmpegBin ?? "ffmpeg";
	const ffprobeBin = options.ffprobeBin ?? "ffprobe";

	const extension = musicExtension(basename(options.file));
	if (!extension) {
		throw new Error(
			`${options.file}: unsupported audio format — use one of mp3, wav, flac, m4a, ogg, opus`,
		);
	}
	const input = musicInputSchema.safeParse({
		source: options.source,
		licence: options.licence,
		licenceUrl: options.licenceUrl ?? null,
		attribution: options.attribution ?? null,
		...options.settings,
	});
	if (!input.success) {
		throw new Error(
			`music refused: ${input.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`,
		);
	}
	if (!existsSync(options.file)) {
		throw new Error(`${options.file} does not exist`);
	}
	const sourceBytes = new Uint8Array(await readFile(options.file));
	const sourceSha256 = sha256Hex(sourceBytes);
	let reuse: MusicConfig | null = null;

	// Same source, same DSP settings → the prepared loop stands.
	const previous = await readMusicConfig(configFile).catch(() => null);
	if (
		previous &&
		previous.sourceSha256 === sourceSha256 &&
		previous.sourceKey.endsWith(`.${extension}`) &&
		previous.crossfadeS === input.data.crossfadeS &&
		previous.targetLufs === input.data.targetLufs
	) {
		// Each environment has its own buckets: the prepared track may be
		// recorded (by a run against the other environment) yet missing here.
		// Then rebuild it — the chain is deterministic — and upload the SAME
		// version, refusing if the rebuilt loop's bytes differ from the record.
		const present = await io.publicStore.head(previous.publicKey);
		if (present || options.dryRun) {
			return { config: previous, site: siteRecord(previous), uploaded: false, unchanged: true };
		}
		reuse = previous;
	}
	const version = reuse ? reuse.version : (previous?.version ?? 0) + 1;

	const sourceS = await probeDurationSeconds(options.file, ffprobeBin);
	const minimum = Math.max(MUSIC_MIN_SOURCE_S, 4 * input.data.crossfadeS);
	if (sourceS < minimum) {
		throw new Error(
			`music refused: the track is ${sourceS.toFixed(1)} s long — at least ${minimum} s is needed for a ${input.data.crossfadeS} s loop crossfade`,
		);
	}

	const workDir = await mkdtemp(join(tmpdir(), "fabaluna-music-"));
	try {
		const source = join(workDir, `source.${extension}`);
		await writeFile(source, sourceBytes);
		const loop = join(workDir, "loop.wav");
		await buildLoop({ ffmpegBin, input: source, output: loop, crossfadeS: input.data.crossfadeS });

		// Linear normalization to the target (measured gain; the converge's
		// limiter owns the peaks — no dynamic compression of the music).
		const measured = parseLoudnormMeasurements(
			(
				await run(ffmpegBin, [
					"-y",
					"-i",
					loop,
					"-af",
					`loudnorm=I=${input.data.targetLufs}:TP=-1.5:LRA=20:print_format=json`,
					"-f",
					"null",
					"-",
				])
			).stderr,
			"the music track is silent — choose a different track",
		);
		const gained = join(workDir, "loop-gain.wav");
		await run(ffmpegBin, [
			"-y",
			"-i",
			loop,
			"-af",
			`volume=${(input.data.targetLufs - measured.inputI).toFixed(2)}dB`,
			"-c:a",
			"pcm_s16le",
			gained,
		]);
		const encodedPath = join(workDir, "loop.mp3");
		const encoded = await convergeEncode({
			ffmpegBin,
			input: gained,
			output: encodedPath,
			targetLufs: input.data.targetLufs,
			encodeArgs: MUSIC_ARGS,
			workDir,
		});
		if (encoded.truePeakDbtp > MAX_TRUE_PEAK_DBTP || encoded.lufs > MUSIC_MAX_LUFS) {
			throw new Error(
				`music refused: the encoded loop measures ${encoded.lufs.toFixed(1)} LUFS / ${encoded.truePeakDbtp.toFixed(2)} dBTP (needs ≤ ${MUSIC_MAX_LUFS} LUFS and ≤ ${MAX_TRUE_PEAK_DBTP} dBTP)`,
			);
		}
		const loopBytes = new Uint8Array(await readFile(encodedPath));
		const durationS = Math.round((await probeDurationSeconds(loop, ffprobeBin)) * 1000) / 1000;

		if (reuse) {
			if (sha256Hex(loopBytes) !== reuse.loopSha256) {
				throw new Error(
					`music refused: rebuilding v${reuse.version} for this environment produced different bytes than the recorded loop (${reuse.loopSha256.slice(0, 12)}…) — prepare a new version instead`,
				);
			}
			await io.privateStore.put(reuse.sourceKey, sourceBytes, musicContentType(extension));
			await io.privateStore.put(
				`${reuse.sourceKey}.json`,
				JSON.stringify(reuse, null, "\t"),
				"application/json",
			);
			await uploadPublished(io, reuse.publicKey, loopBytes, "audio/mpeg", { coverApproved: false });
			return { config: reuse, site: siteRecord(reuse), uploaded: true, unchanged: true };
		}

		const config = musicConfigSchema.parse({
			id: MUSIC_ID,
			version,
			...input.data,
			sourceKey: musicSourceKey(version, extension),
			sourceSha256,
			publicKey: musicPublicKey(version),
			loopSha256: sha256Hex(loopBytes),
			lufs: Math.round(encoded.lufs * 10) / 10,
			truePeakDbtp: Math.round(encoded.truePeakDbtp * 100) / 100,
			durationS,
			preparedAt: new Date().toISOString(),
		});
		const site = siteRecord(config);
		if (options.dryRun) {
			return { config, site, uploaded: false, unchanged: false };
		}

		// The original + its provenance stay private; the loop is public.
		await io.privateStore.put(config.sourceKey, sourceBytes, musicContentType(extension));
		await io.privateStore.put(
			`${config.sourceKey}.json`,
			JSON.stringify(config, null, "\t"),
			"application/json",
		);
		await uploadPublished(io, config.publicKey, loopBytes, "audio/mpeg", { coverApproved: false });

		await mkdir(dirname(configFile), { recursive: true });
		await writeFile(configFile, `${JSON.stringify(config, null, "\t")}\n`, "utf8");
		await mkdir(dirname(siteFile), { recursive: true });
		await writeFile(siteFile, `${JSON.stringify(site, null, "\t")}\n`, "utf8");
		return { config, site, uploaded: true, unchanged: false };
	} finally {
		await rm(workDir, { recursive: true, force: true });
	}
}
