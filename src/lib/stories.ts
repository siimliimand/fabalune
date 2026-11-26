import { and, asc, eq, inArray } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { getDbAsync } from "@/db/client";
import type { AudioAsset } from "@/db/schema";
import { audioAssets, chapterI18n, chapters, stories, storyI18n } from "@/db/schema";

/** Status conventions of the content tables (application-level, not DB constraints). */
const PUBLISHED = "published";
const AUDIO_READY = "ready";

/**
 * Uncached id lookup for (lang, slug).
 *
 * The page data should be tagged `story:<id>` (design decision 5), but the id
 * is not derivable from (lang, slug) alone, so it is looked up first. This
 * query is deliberately not cached: it runs only during a page regeneration
 * (renders happen only on ISR cache misses), never on cache hits, so its cost
 * is one indexed D1 read per render.
 */
async function lookupPublishedStoryId(lang: string, slug: string): Promise<string | null> {
	const db = await getDbAsync();
	const [row] = await db
		.select({ id: stories.id })
		.from(stories)
		.innerJoin(storyI18n, eq(storyI18n.storyId, stories.id))
		.where(
			and(
				eq(storyI18n.lang, lang),
				eq(storyI18n.slug, slug),
				eq(stories.status, PUBLISHED),
				eq(storyI18n.status, PUBLISHED),
			),
		)
		// (lang, slug) is unique in story_i18n; limit(1) is belt and braces.
		.limit(1);
	return row?.id ?? null;
}

/**
 * Full page data for one story language version. Uncached; wrapped by
 * getStoryPage. Returns null when there is no published story/i18n row for
 * (lang, slug), which the page turns into a 404. Chapters come back by number
 * ascending with their language version joined in (chapters without a row in
 * the requested language are skipped); per chapter language version, the
 * newest `ready` audio asset is attached, or null.
 */
async function fetchStoryPage(lang: string, slug: string) {
	const db = await getDbAsync();
	const [storyRow] = await db
		.select({ story: stories, i18n: storyI18n })
		.from(storyI18n)
		.innerJoin(stories, eq(stories.id, storyI18n.storyId))
		.where(
			and(
				eq(storyI18n.lang, lang),
				eq(storyI18n.slug, slug),
				eq(stories.status, PUBLISHED),
				eq(storyI18n.status, PUBLISHED),
			),
		)
		.limit(1);
	if (!storyRow) {
		return null;
	}

	const chapterRows = await db
		.select({ chapter: chapters, i18n: chapterI18n })
		.from(chapters)
		.innerJoin(chapterI18n, and(eq(chapterI18n.chapterId, chapters.id), eq(chapterI18n.lang, lang)))
		.where(eq(chapters.storyId, storyRow.story.id))
		.orderBy(asc(chapters.number));

	// Regenerating narration inserts a new row with the next version; keep the
	// newest ready one per chapter language version.
	const audioByChapterI18nId = new Map<string, AudioAsset>();
	const chapterI18nIds = chapterRows.map((row) => row.i18n.id);
	if (chapterI18nIds.length > 0) {
		const readyAudio = await db
			.select()
			.from(audioAssets)
			.where(
				and(
					inArray(audioAssets.chapterI18nId, chapterI18nIds),
					eq(audioAssets.status, AUDIO_READY),
				),
			);
		for (const asset of readyAudio) {
			const current = audioByChapterI18nId.get(asset.chapterI18nId);
			if (!current || asset.version > current.version) {
				audioByChapterI18nId.set(asset.chapterI18nId, asset);
			}
		}
	}

	return {
		story: storyRow.story,
		i18n: storyRow.i18n,
		chapters: chapterRows.map((row) => ({
			chapter: row.chapter,
			i18n: row.i18n,
			audio: audioByChapterI18nId.get(row.i18n.id) ?? null,
		})),
	};
}

export type StoryPage = NonNullable<Awaited<ReturnType<typeof fetchStoryPage>>>;

/**
 * Cached page data for (lang, slug), tagged `story:<id>` and `lang:<lang>` so
 * the revalidation endpoint can purge it with `revalidateTag(tag, "max")`
 * (design decision 5).
 *
 * unstable_cache fixes an entry's tags when the cached function is created,
 * not per call, and the story id is not known until the lookup above has run —
 * so the cached function is created per call, during render, with the id in
 * scope. Each cache entry therefore gets its own `story:<id>` tag. This
 * mirrors the unstable_cache docs' example, which creates the cached function
 * inside the component with the user id as a key part.
 */
export async function getStoryPage(lang: string, slug: string): Promise<StoryPage | null> {
	const id = await lookupPublishedStoryId(lang, slug);
	if (!id) {
		return null;
	}
	const getCachedStoryPage = unstable_cache(
		() => fetchStoryPage(lang, slug),
		["story-page", lang, slug],
		{ tags: [`story:${id}`, `lang:${lang}`] },
	);
	return getCachedStoryPage();
}
