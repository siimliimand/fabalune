import { unstable_cache } from "next/cache";
import { getDbAsync } from "@/db/client";
import { getStoryBySlug, getStoryEpisodes } from "@/db/queries/content";
import type { AudioAsset, Chapter, ChapterI18n, Story, StoryI18n } from "@/db/schema";

/** The page data of one story language version: story, its metadata and the
 * chapters by number with their language version and newest ready audio. */
export type StoryPage = {
	story: Story;
	i18n: StoryI18n;
	chapters: Array<{ chapter: Chapter; i18n: ChapterI18n; audio: AudioAsset | null }>;
};

/**
 * Cached page data for (lang, slug), tagged `story:<id>` and `lang:<lang>` so
 * the revalidation endpoint can purge it with `revalidateTag(tag, "max")`
 * (design decision 5). All content reads go through the query layer
 * (src/db/queries/content.ts), which resolves published-only language
 * versions in unrestricted markets — a draft, beta or restricted version
 * turns into null here and the page 404s.
 *
 * unstable_cache fixes an entry's tags when the cached function is created,
 * not per call, and the story id is not known until the story has been
 * resolved — so the cached function is created per call, during render, with
 * the id in scope. Each cache entry therefore gets its own `story:<id>` tag.
 * The id lookup runs uncached: it costs one indexed read per render, and
 * renders happen only on ISR cache misses.
 *
 * The cached function re-resolves the story rows (not just the episodes) so a
 * revalidation serves fresh title/summary/text, and re-derives the database
 * inside the cached context via getDbAsync (see src/db/client.ts).
 */
export async function getStoryPage(lang: string, slug: string): Promise<StoryPage | null> {
	const found = await getStoryBySlug(await getDbAsync(), lang, slug);
	if (!found) {
		return null;
	}
	const id = found.story.id;
	const getCachedStoryPage = unstable_cache(
		async (): Promise<StoryPage | null> => {
			const db = await getDbAsync();
			const fresh = await getStoryBySlug(db, lang, slug);
			if (!fresh) {
				return null;
			}
			const episodes = await getStoryEpisodes(db, fresh.story, lang);
			return {
				story: fresh.story,
				i18n: fresh.i18n,
				chapters: episodes.map(({ chapter, i18n, audio }) => ({ chapter, i18n, audio })),
			};
		},
		["story-page", lang, slug],
		{ tags: [`story:${id}`, `lang:${lang}`] },
	);
	return getCachedStoryPage();
}
