/**
 * Cache-tag assembly for the pages' unstable_cache wrappers (task 2.2) —
 * deliberately a pure module with no next/* imports, so the unit tests pin
 * the revalidation contract without a Next.js runtime.
 *
 * Tags let `POST /api/admin/revalidate` purge exactly what a publish touched
 * (`revalidateTag(tag, "max")`; platform-foundation decision 5). These exact
 * strings are the contract between the wrappers, the revalidation endpoint,
 * the e2e revalidation spec and the pipeline's future publish step — renaming
 * one silently breaks cache purges.
 */

/** The tags of one story's pages in a language. */
export function storyTags(storyId: string, lang: string): string[] {
	return [`story:${storyId}`, `lang:${lang}`];
}

/** The tags of a language's listing pages (catalog and home). */
export function catalogTags(lang: string): string[] {
	return [`catalog:${lang}`, `lang:${lang}`];
}

/**
 * The tags of a collection hub: the listing tags plus every member's story
 * tag, so publishing a new version of a member story refreshes the hub that
 * lists it.
 */
export function collectionTags(lang: string, memberStoryIds: readonly string[]): string[] {
	return [...catalogTags(lang), ...memberStoryIds.map((id) => `story:${id}`)];
}
