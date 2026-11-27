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
