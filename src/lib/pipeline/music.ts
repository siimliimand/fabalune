/**
 * The shared bedtime music (add-audio-bookends; owner decision 2026-12-02):
 * the music is NOT mixed into episode files — the player plays it after the
 * episode, looped, for a parent-chosen length. The pipeline prepares the
 * track once (`pnpm pipeline music`): a seamless loop, normalized, encoded,
 * published to the PUBLIC bucket at `music/bedtime-v<version>.mp3`, with the
 * source original and its provenance kept in the private bucket.
 *
 * Two files record it:
 * - `pipeline/music/bedtime.json` — provenance (licence, source, digests,
 *   measurements), tracked in git so a change shows in review;
 * - `src/lib/player/bedtime-music.json` — what the site reads:
 *   `{ "track": { key, version, durationS } | null }`.
 *
 * Pure: the preparation lives in pipeline/io/music-config.ts.
 */

import { z } from "zod";
import { MUSIC_MAX_LUFS } from "./qa-metrics";

/** The source formats the preparation accepts. */
export const MUSIC_EXTENSIONS = ["mp3", "wav", "flac", "m4a", "ogg", "opus"] as const;
export type MusicExtension = (typeof MUSIC_EXTENSIONS)[number];

/** The music id (one shared track). */
export const MUSIC_ID = "bedtime";

/** Defaults: a 4 s equal-power loop crossfade; −24 LUFS (margin under −22). */
export const MUSIC_DEFAULTS = {
	crossfadeS: 4,
	targetLufs: -24,
} as const;

/** The shortest usable source: the loop must be far longer than its seam. */
export const MUSIC_MIN_SOURCE_S = 20;

const required = (what: string) =>
	z
		.string({ error: `${what} is required (audio-narration "Bedtime music")` })
		.trim()
		.min(1, `${what} is required (audio-narration "Bedtime music")`);

/** The operator's inputs to `pnpm pipeline music` (validated before any work). */
export const musicInputSchema = z.object({
	source: required("the music source"),
	licence: required("the music licence"),
	licenceUrl: z.string().url().nullish(),
	attribution: z.string().trim().min(1).nullish(),
	crossfadeS: z.number().min(1).max(15).default(MUSIC_DEFAULTS.crossfadeS),
	targetLufs: z.number().max(MUSIC_MAX_LUFS).min(-40).default(MUSIC_DEFAULTS.targetLufs),
});
export type MusicInput = z.infer<typeof musicInputSchema>;

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

/** `pipeline/music/bedtime.json`: the provenance record. */
export const musicConfigSchema = musicInputSchema.extend({
	id: z.literal(MUSIC_ID),
	/** Bumped on every new loop; both keys carry it. */
	version: z.number().int().min(1),
	/** The private-bucket original: music/source/bedtime-v<version>.<ext>. */
	sourceKey: z.string().regex(/^music\/source\/bedtime-v\d+\.(?:mp3|wav|flac|m4a|ogg|opus)$/),
	sourceSha256: sha256Schema,
	/** The public-bucket loop: music/bedtime-v<version>.mp3. */
	publicKey: z.string().regex(/^music\/bedtime-v\d+\.mp3$/),
	loopSha256: sha256Schema,
	/** The ENCODED loop's measurements. */
	lufs: z.number().max(MUSIC_MAX_LUFS),
	truePeakDbtp: z.number(),
	/** One pass of the loop, in seconds. */
	durationS: z.number().positive(),
	preparedAt: z.string(),
});
export type MusicConfig = z.infer<typeof musicConfigSchema>;

/** `src/lib/player/bedtime-music.json`: the site's view of the track. */
export const bedtimeMusicSiteSchema = z.object({
	track: z
		.object({
			key: z.string().regex(/^music\/bedtime-v\d+\.mp3$/),
			version: z.number().int().min(1),
			durationS: z.number().positive(),
		})
		.nullable(),
});
export type BedtimeMusicSite = z.infer<typeof bedtimeMusicSiteSchema>;

/** The public loop key of a version. */
export function musicPublicKey(version: number): string {
	return `music/${MUSIC_ID}-v${version}.mp3`;
}

/** The private source key of a version. */
export function musicSourceKey(version: number, extension: MusicExtension): string {
	return `music/source/${MUSIC_ID}-v${version}.${extension}`;
}

/** Is this a documented public music key? (the public-upload guard) */
export function isMusicKey(key: string): boolean {
	return /^music\/bedtime-v\d+\.mp3$/.test(key);
}

/** The accepted extension of a file name, or null. */
export function musicExtension(fileName: string): MusicExtension | null {
	const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
	return (MUSIC_EXTENSIONS as readonly string[]).includes(extension)
		? (extension as MusicExtension)
		: null;
}

/** The content type of a source upload. */
export function musicContentType(extension: MusicExtension): string {
	switch (extension) {
		case "mp3":
			return "audio/mpeg";
		case "wav":
			return "audio/wav";
		case "flac":
			return "audio/flac";
		case "m4a":
			return "audio/mp4";
		case "ogg":
		case "opus":
			return "audio/ogg";
	}
}

/** The site record for a prepared track. */
export function siteRecord(config: MusicConfig): BedtimeMusicSite {
	return {
		track: { key: config.publicKey, version: config.version, durationS: config.durationS },
	};
}
