/**
 * The account area's favorites read (add-free-accounts task 3.2, design
 * decision 3). Favorites are per STORY; the page links each one to the
 * BEST AVAILABLE language version for the viewer:
 *
 *   1. the story's published, market-unrestricted version in the requested
 *      language;
 *   2. otherwise ANY published version (a favorite never disappears because
 *      the viewer switched language — the lowest lang code wins deterministically).
 *
 * Same visibility rules as every listing (content.ts): both statuses
 * published, applied in SQL. Lives in the query layer — the single content
 * read surface. Relative imports only (workers-runtime tests).
 */

import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../../db/client";
import { favorites, stories, storyI18n, storyRestrictions } from "../../db/schema";
import type { StoryI18nStatus, StoryType } from "../../db/schema/vocabulary";
import { isStoryType } from "../../db/schema/vocabulary";

const PUBLISHED = "published" satisfies StoryI18nStatus;

export type FavoriteStoryLink = {
	storyId: string;
	/** The best available version's language. */
	lang: string;
	/** The best available version's address slug. */
	slug: string;
	title: string;
	type: StoryType;
};

/**
 * The signed-in user's favorites as best-available-version links, newest
 * favorite first.
 */
export async function listFavoriteStories(
	db: Db,
	userId: string,
	lang: string,
): Promise<FavoriteStoryLink[]> {
	const rows = await db
		.select({
			storyId: favorites.storyId,
			createdAt: favorites.createdAt,
			versionLang: storyI18n.lang,
			slug: storyI18n.slug,
			title: storyI18n.title,
			type: stories.type,
		})
		.from(favorites)
		.innerJoin(stories, and(eq(stories.id, favorites.storyId), eq(stories.status, PUBLISHED)))
		.innerJoin(
			storyI18n,
			and(eq(storyI18n.storyId, favorites.storyId), eq(storyI18n.status, PUBLISHED)),
		)
		.where(eq(favorites.userId, userId))
		.orderBy(asc(favorites.createdAt), asc(storyI18n.lang));

	if (rows.length === 0) {
		return [];
	}

	// Market restrictions for the requested language across the favorited
	// stories (the same rule the catalog applies): a version restricted in
	// `lang` is not the "best available" one even when published.
	const storyIds = [...new Set(rows.map((row) => row.storyId))];
	const restricted = new Set(
		(
			await db
				.select({ storyId: storyRestrictions.storyId })
				.from(storyRestrictions)
				.where(and(inArray(storyRestrictions.storyId, storyIds), eq(storyRestrictions.lang, lang)))
		).map((row) => row.storyId),
	);

	// Group by story (rows arrive oldest-favorite-first; versions in lang
	// order), then pick: the requested language when unrestricted, else the
	// alphabetically first published version.
	const byStory = new Map<string, typeof rows>();
	for (const row of rows) {
		const list = byStory.get(row.storyId);
		if (list) {
			list.push(row);
		} else {
			byStory.set(row.storyId, [row]);
		}
	}

	const links: Array<FavoriteStoryLink & { createdAt: number }> = [];
	for (const [storyId, versions] of byStory) {
		const preferred = restricted.has(storyId)
			? undefined
			: versions.find((version) => version.versionLang === lang);
		const chosen = preferred ?? versions[0];
		if (!isStoryType(chosen.type)) {
			throw new Error(`unknown story type in database: ${chosen.type}`);
		}
		links.push({
			storyId,
			lang: chosen.versionLang,
			slug: chosen.slug,
			title: chosen.title,
			type: chosen.type,
			createdAt: chosen.createdAt,
		});
	}

	// Newest favorite first (each story's group carries its favorite time).
	return links
		.sort((a, b) => b.createdAt - a.createdAt)
		.map(({ createdAt: _createdAt, ...link }) => link);
}
