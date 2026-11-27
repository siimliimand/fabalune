/**
 * Bucket placement (audio-delivery "Private storage"): a free chapter's
 * finished master has a published address — the public bucket keeps it and
 * the private bucket retains the copy — while a paid chapter's master lives
 * in the private bucket ONLY (no public address a non-subscriber could hit;
 * the stream endpoint serves it after the entitlement check).
 */

export type BucketPlacement = "public+private" | "private-only";

/**
 * Where the finished master of `chapterNumber` goes, given the story's
 * `free_chapters`. Chapter numbers are 1-based; a tale is chapter 1.
 */
export function placement(freeChapters: number, chapterNumber: number): BucketPlacement {
	return chapterNumber <= freeChapters ? "public+private" : "private-only";
}
