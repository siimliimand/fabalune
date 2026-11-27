/**
 * The story bible's length and shape checks (editorial-format), as pure
 * functions (add-pipeline-cli design decision 8): tale 900–1400 words,
 * book episode 1200–1600 words, the about block 80–150 words, and the
 * recap sentence required on every episode after the first. Out-of-range
 * length is FLAGGED — publish requires a recorded owner override, it never
 * silently passes.
 */

export const TALE_WORD_RANGE = { min: 900, max: 1400 } as const;
export const EPISODE_WORD_RANGE = { min: 1200, max: 1600 } as const;
export const ABOUT_BLOCK_WORD_RANGE = { min: 80, max: 150 } as const;

export type StoryKind = "tale" | "book";

/** Words are whitespace-separated tokens (the editor's own mental model). */
export function countWords(text: string): number {
	return text.split(/\s+/).filter((word) => word.length > 0).length;
}

export type LengthVerdict = {
	words: number;
	range: readonly [number, number];
	/** true → within range. */
	ok: boolean;
};

/** The length gate for one text. */
export function checkLength(kind: StoryKind, text: string): LengthVerdict {
	const range = kind === "tale" ? TALE_WORD_RANGE : EPISODE_WORD_RANGE;
	const words = countWords(text);
	return { words, range: [range.min, range.max], ok: words >= range.min && words <= range.max };
}

/** The about-block gate (editorial-format "About this tale block"). */
export function checkAboutBlock(aboutMd: string): LengthVerdict {
	const words = countWords(aboutMd);
	return {
		words,
		range: [ABOUT_BLOCK_WORD_RANGE.min, ABOUT_BLOCK_WORD_RANGE.max],
		ok: words >= ABOUT_BLOCK_WORD_RANGE.min && words <= ABOUT_BLOCK_WORD_RANGE.max,
	};
}

/** Episodes 2+ open with a recap (editorial-format "Episode shape"). */
export function recapRequired(chapterNumber: number): boolean {
	return chapterNumber >= 2;
}

/**
 * The recap gate: an episode 2+ must carry a non-empty recap. The retell
 * draft carries recap as an explicit field, so presence is checkable
 * without heuristics on the text.
 */
export function checkRecap(
	chapterNumber: number,
	recap: string | null | undefined,
): {
	ok: boolean;
	required: boolean;
} {
	const required = recapRequired(chapterNumber);
	return {
		ok: !required || (recap !== null && recap !== undefined && recap.trim().length > 0),
		required,
	};
}

/**
 * Estimated listening minutes from word count (the catalog's length buckets
 * sum `chapter_i18n.est_minutes`). Bedtime pace ~140 wpm, minimum 1.
 */
export function estimateMinutes(text: string): number {
	return Math.max(1, Math.round(countWords(text) / 140));
}
