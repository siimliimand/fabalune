/**
 * Bucket placement (audio-delivery "Private storage"): a free chapter's
 * finished master has a published address — the public bucket keeps it and
 * the private bucket retains the copy — while a paid chapter's master lives
 * in the private bucket ONLY (no public address a non-subscriber could hit;
 * the stream endpoint serves it after the entitlement check).
 */

export type BucketPlacement = "public+private" | "private-only";

/**
 * Where the finished master of `chapterNumber` goes. A TALE's audio is always
 * free (access-model; the app's isFreeChapter in src/lib/entitlement.ts treats
 * every tale chapter as free), whatever `free_chapters` says; a book's chapter
 * is free when `chapterNumber <= freeChapters`. Chapter numbers are 1-based.
 */
export function placement(
	freeChapters: number,
	chapterNumber: number,
	storyKind: "tale" | "book" = "book",
): BucketPlacement {
	if (storyKind === "tale") {
		return "public+private";
	}
	return chapterNumber <= freeChapters ? "public+private" : "private-only";
}
