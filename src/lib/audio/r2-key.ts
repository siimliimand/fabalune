import { z } from "zod";

/**
 * Shape of `audio_assets.r2_key` (add-content-model design decision 7):
 *
 *   <lang>/<story-slug>/<file>.mp3   (or .wav)
 *
 * - the first segment is a lowercase language code (2–8 letters, the primary
 *   BCP-47 subtag shape of the localization plan);
 * - the story-slug and file segments are slugs: lowercase ASCII
 *   alphanumerics, hyphen-separated (`en/seed-the-three-little-pigs/ch1-v1.mp3`);
 * - no leading or trailing slash, no empty segments (double slashes), no
 *   `..` — so a key can never traverse out of its prefix or, read-side, turn
 *   a stream redirect into a cross-origin jump.
 *
 * One schema serves both boundaries: the seed validates every key it writes
 * (the only writer today; `add-pipeline-cli` adopts it for the pipeline),
 * and the stream route validates before it builds the free-chapter redirect
 * Location. A database CHECK constraint was rejected in favour of this
 * module (design decision 7): vocabulary evolution stays a one-file change.
 */

/** A slug segment: lowercase ASCII alphanumerics, hyphen-separated. */
const SLUG_SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A ULID segment: exactly 26 Crockford base32 characters (the newUlid
 * alphabet, no I/L/O/U) — voice-sample keys embed the row's id, which is a
 * ULID, not a slug.
 */
const ULID_SEGMENT = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** First segment: a lowercase language code, e.g. "en", "de", "fil". */
const LANG_SEGMENT = /^[a-z]{2,8}$/;

/** The only audio container extensions a narration asset may carry. */
const AUDIO_EXTENSION = /\.(mp3|wav)$/;

export const r2KeySchema = z
	.string()
	.refine((key) => key.length > 0, { message: "must not be empty" })
	.refine((key) => !key.startsWith("/") && !key.endsWith("/"), {
		message: "must not have a leading or trailing slash",
	})
	.refine((key) => !key.includes("//"), { message: "must not have empty segments" })
	.refine((key) => key.split("/").every((segment) => !segment.includes("..")), {
		message: "must not contain '..' segments",
	})
	.refine((key) => AUDIO_EXTENSION.test(key), {
		message: "must end with .mp3 or .wav",
	})
	.refine(
		(key) => {
			const segments = key.split("/");
			if (segments.length !== 3) {
				return false;
			}
			const [lang, storySlug, file] = segments;
			return (
				lang !== undefined &&
				LANG_SEGMENT.test(lang) &&
				storySlug !== undefined &&
				SLUG_SEGMENT.test(storySlug) &&
				file !== undefined &&
				SLUG_SEGMENT.test(file.replace(AUDIO_EXTENSION, ""))
			);
		},
		{
			message: "must be <lang>/<story-slug>/<file> with lowercase slug segments",
		},
	);

export type R2Key = z.infer<typeof r2KeySchema>;

/**
 * Shape of `voice_samples.r2_key` (add-voice-sample design decisions 1–2):
 *
 *   samples/<lang>/<sample-id>.mp3
 *
 * Its own `samples/` prefix under the PUBLIC bucket — the excerpt is free
 * audio, so it is served directly (no entitlement check, no Worker route)
 * under the existing "Public delivery of free audio" requirement. One key
 * per sample id (a ULID), so a re-cut never needs cache invalidation and a
 * retired sample's bytes can never be mistaken for a live one's.
 */
export const voiceSampleKeySchema = z.string().refine(
	(key) => {
		const segments = key.split("/");
		if (segments.length !== 3) {
			return false;
		}
		const [prefix, lang, file] = segments;
		return (
			prefix === "samples" &&
			lang !== undefined &&
			LANG_SEGMENT.test(lang) &&
			file?.endsWith(".mp3") &&
			ULID_SEGMENT.test(file.slice(0, -4))
		);
	},
	{ message: "must be samples/<lang>/<26-char ULID>.mp3" },
);

export type VoiceSampleR2Key = z.infer<typeof voiceSampleKeySchema>;

/** The public-bucket key of one voice sample (the shape above). */
export function voiceSampleR2Key(lang: string, id: string): string {
	return `samples/${lang}/${id}.mp3`;
}

/**
 * The absolute public URL of one bucket key, or null when the base is
 * unconfigured (the composeCoverUrl posture: pages never emit a junk URL).
 * Pure — the pages pass `PUBLIC_AUDIO_BASE_URL` in as a prop.
 */
export function publicAudioUrl(base: string | null | undefined, r2Key: string): string | null {
	const trimmed = base?.trim().replace(/\/+$/, "");
	if (!trimmed) {
		return null;
	}
	return `${trimmed}/${r2Key}`;
}
