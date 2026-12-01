/**
 * Tonight's story (add-story-pages task 2.3, design decision 8): a
 * deterministic daily pick from the published tales of a language.
 *
 * The home page highlights one tale per UTC day; the pick is
 * `daysSinceEpochUtc mod count` over the catalog's title-ordered tales, so
 * the same day picks the same tale in every region, the next day rotates to
 * the next tale, and no curation data is needed. Draft and beta versions
 * never reach this picker through the catalog query, and the filter below
 * keeps that invariant true even if a caller hands over more than the
 * catalog promises (the unit test pins it).
 */

import type { Story, StoryI18n } from "../db/schema";

/** The catalog-shaped rows the picker works on: type, publication state, title. */
export type TonightCandidate = {
	story: Pick<Story, "type">;
	i18n: Pick<StoryI18n, "status" | "title">;
};

/** Whole UTC days since the Unix epoch — the home page's rotation counter. */
export function daysSinceEpochUtc(nowMs: number): number {
	return Math.floor(nowMs / 86_400_000);
}

/**
 * Seconds until the next UTC midnight (minimum 1): the home cache entry's
 * `revalidate`, so tonight's highlight rolls over within the night without
 * touching the on-demand tags.
 */
export function secondsUntilNextUtcMidnight(nowMs: number): number {
	const nextMidnight = (daysSinceEpochUtc(nowMs) + 1) * 86_400_000;
	return Math.max(1, Math.ceil((nextMidnight - nowMs) / 1000));
}

/**
 * The published tale highlighted on `day` (a days-since-epoch-UTC count).
 * Orders by title (the catalog query's order, repeated here so the picker is
 * self-contained), picks `day mod count`, returns null when nothing
 * qualifies.
 */
export function pickTonightsStory<C extends TonightCandidate>(
	entries: readonly C[],
	day: number,
): C | null {
	const tales = entries
		.filter((entry) => entry.story.type === "tale" && entry.i18n.status === "published")
		.sort((a, b) => (a.i18n.title < b.i18n.title ? -1 : a.i18n.title > b.i18n.title ? 1 : 0));
	if (tales.length === 0) {
		return null;
	}
	return tales[((day % tales.length) + tales.length) % tales.length] ?? null;
}

/** What the home page needs to play tonight's tale in place. */
export type TonightPlayback = {
	chapterId: string;
	chapterI18nId: string;
	audio: { id: string; durationS: number };
};

/**
 * Tonight's in-place playback (refine-bedtime-ritual task 1.3, content-catalog
 * "Home page" — "Tonight's story played in place"): the tale's first chapter
 * version with its newest READY master, or null when no narration is ready
 * (the home page then links to the story page instead).
 */
export function tonightPlayback(
	episodes: ReadonlyArray<{
		chapter: { id: string };
		i18n: { id: string };
		audio: { id: string; durationS: number } | null;
	}>,
): TonightPlayback | null {
	const first = episodes[0];
	if (!first?.audio) {
		return null;
	}
	return {
		chapterId: first.chapter.id,
		chapterI18nId: first.i18n.id,
		audio: { id: first.audio.id, durationS: first.audio.durationS },
	};
}
