/**
 * The fresh-retellings similarity gate (content-catalog): a retelling must
 * be a new work, never a copied source. The detector normalizes both texts
 * (case, punctuation, whitespace — the §7.7 rule) and flags any run of
 * `MIN_RUN` or more consecutive identical words, with a note naming the
 * first offending run so the rewrite knows where to start.
 */

/** A run of at least this many identical consecutive words is a flag. */
export const MIN_CONSECUTIVE_WORDS = 8;

/** Lowercase, strip punctuation, split on whitespace. */
export function normalizeWords(text: string): string[] {
	return (
		text
			.toLowerCase()
			// Apostrophes inside words stay; every other punctuation mark is a separator.
			.replace(/[^\p{L}\p{N}'’\s]/gu, " ")
			.split(/\s+/)
			.filter((word) => word.length > 0)
	);
}

export type SimilarityHit = {
	/** The 1-based word index in the retelling where the run starts. */
	retellWord: number;
	/** The 1-based word index in the source where the run starts. */
	sourceWord: number;
	/** The identical words themselves (the note quotes them). */
	words: string[];
};

/**
 * Find the first run of at least `minRun` consecutive identical words in the
 * two normalized word lists. A simple alignment walk is enough: the gate
 * flags verbatim copying, which shows up as long unbroken runs — no fuzzy
 * matching needed for that.
 */
export function findLongestCommonRun(
	retellWords: readonly string[],
	sourceWords: readonly string[],
	minRun: number = MIN_CONSECUTIVE_WORDS,
): SimilarityHit | null {
	let best: SimilarityHit | null = null;
	for (let i = 0; i + minRun <= retellWords.length; i++) {
		for (let j = 0; j + minRun <= sourceWords.length; j++) {
			if (retellWords[i] !== sourceWords[j]) {
				continue;
			}
			let length = 0;
			while (
				i + length < retellWords.length &&
				j + length < sourceWords.length &&
				retellWords[i + length] === sourceWords[j + length]
			) {
				length++;
			}
			if (length >= minRun && (best === null || length > best.words.length)) {
				best = {
					retellWord: i + 1,
					sourceWord: j + 1,
					words: retellWords.slice(i, i + length),
				};
			}
		}
	}
	return best;
}

export type SimilarityVerdict = {
	flagged: boolean;
	note: string | null;
};

/**
 * Compare a retelling against its stored source text. `flagged` means
 * publish refuses — the chapter is rewritten, never overridden (add-pipeline-cli
 * design decision 8). The note quotes the first `MIN_CONSECUTIVE_WORDS` of
 * the longest run.
 */
export function checkSimilarity(retelling: string, source: string): SimilarityVerdict {
	const hit = findLongestCommonRun(normalizeWords(retelling), normalizeWords(source));
	if (hit === null) {
		return { flagged: false, note: null };
	}
	const quoted = hit.words.slice(0, MIN_CONSECUTIVE_WORDS).join(" ");
	return {
		flagged: true,
		note: `${hit.words.length} consecutive identical words with the source (retelling word ${hit.retellWord}, source word ${hit.sourceWord}): "${quoted}…"`,
	};
}
