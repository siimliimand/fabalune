/**
 * The QA metrics (audio-narration "Speech-to-text verification" +
 * "Bedtime-safe loudness"), pure so the offline rig and the real run share
 * exactly one gate. Tolerances, made explicit (add-pipeline-cli design
 * decision 7): episode-level word error rate ≤ 2% AND zero missing
 * sentences; loudness within 1 LU of −16 LUFS with true peak ≤ −1.5 dBTP.
 */

import { normalizeWords } from "./similarity";

export const MAX_WORD_ERROR_RATE = 0.02;
export const TARGET_LUFS = -16;
export const LUFS_TOLERANCE_LU = 1;
export const MAX_TRUE_PEAK_DBTP = -1.5;
/**
 * The bedtime music's loudness ceiling (add-audio-bookends, audio-narration
 * "Bedtime music"): the prepared loop's integrated loudness is no louder
 * than this, so it plays quieter than the −16 LUFS narration.
 */
export const MUSIC_MAX_LUFS = -22;

/**
 * Fold hyphenated compounds to their solid form BEFORE tokenizing
 * ("grown-ups" → "grownups"). The narrator speaks one word and the
 * transcriber writes the solid form, so a hyphen-split comparison charges a
 * phantom substitution per occurrence (found on the first production title,
 * 2026-11-30: three "grown-ups" cost exactly the 2.1% WER that failed the
 * gate). Only the QA comparison folds — the similarity gate keeps its own
 * §7.7 punctuation-splitting semantics.
 */
export function foldHyphenCompounds(text: string): string {
	return text.replace(/(\p{L})-(\p{L})/gu, "$1$2");
}

/**
 * Canonicalize apostrophes BEFORE tokenizing: the scripts use the
 * typographic apostrophe (’), Scribe transcribes ASCII ('). Without the
 * fold, every possessive of the heroine's name compares as a phantom
 * substitution ("Redcap’s" ≠ "Redcap's"; found with the space-split fold
 * on the second production title, 2026-12-01). Only the QA comparison
 * folds — the similarity gate keeps its own §7.7 semantics.
 */
export function foldApostrophes(text: string): string {
	return text.replace(/[’‘]/gu, "'");
}

/** A token whose letters end here, plus optional closing punctuation. */
const CLAUSE_END = /[.!?,:;]["”’')\]]*$/u;

/** The word a transcript token carries, stripped of attached punctuation. */
function tokenWord(token: string): string {
	return token.replace(/^[^\p{L}\p{N}]+/u, "").replace(/[^\p{L}\p{N}]+$/u, "");
}

/**
 * Fold a space-split proper compound in the TRANSCRIPT back to the script's
 * solid form ("Red Cap" → "Redcap"). Scribe split the heroine's name at
 * every one of its 24 occurrences on the second production title
 * (2026-12-01), which cost exactly the 7.0% WER that failed an otherwise
 * word-perfect read. The fold is evidence-bound and narrow:
 * - the MERGED form must exist as a script word (it never invents merges);
 * - both halves must be capitalized — a proper-name split. Ordinary prose
 *   next to a solid script word ("a cross" beside "across") never merges;
 * - the first half must not end in clause punctuation (no merge across a
 *   sentence boundary: "called Red. Cap came home").
 * Like the hyphen fold, only the QA comparison folds.
 */
export function foldSpaceCompounds(transcript: string, scriptText: string): string {
	const solid = new Set(
		normalizeWords(foldHyphenCompounds(scriptText)).map((word) => word.toLowerCase()),
	);
	const words = transcript.split(/\s+/).filter((token) => token.length > 0);
	const folded: string[] = [];
	for (let i = 0; i < words.length; i += 1) {
		const current = words[i];
		const next = i + 1 < words.length ? words[i + 1] : null;
		const a = tokenWord(current);
		const b = next === null ? "" : tokenWord(next);
		if (
			next !== null &&
			/^\p{Lu}/u.test(a) &&
			/^\p{Lu}/u.test(b) &&
			!CLAUSE_END.test(current) &&
			solid.has(`${a}${b}`.toLowerCase())
		) {
			folded.push(`${a}${b}`);
			i += 1;
		} else {
			folded.push(current);
		}
	}
	return folded.join(" ");
}

/** Classic Levenshtein distance over two word lists. */
function editDistance(a: readonly string[], b: readonly string[]): number {
	let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const current = [i];
		for (let j = 1; j <= b.length; j++) {
			current[j] = Math.min(
				previous[j] + 1,
				current[j - 1] + 1,
				previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
			);
		}
		previous = current;
	}
	return previous[b.length];
}

export type WerVerdict = {
	rate: number;
	scriptWords: number;
	transcriptWords: number;
	ok: boolean;
};

/**
 * Episode-level word error rate: script vs transcript, both normalized.
 * An empty script word list never passes vacuously.
 */
export function wordErrorRate(scriptText: string, transcript: string): WerVerdict {
	const canonical = foldApostrophes(scriptText);
	const scriptWords = normalizeWords(foldHyphenCompounds(canonical));
	const transcriptWords = normalizeWords(
		foldSpaceCompounds(foldHyphenCompounds(foldApostrophes(transcript)), canonical),
	);
	if (scriptWords.length === 0) {
		return { rate: 1, scriptWords: 0, transcriptWords: transcriptWords.length, ok: false };
	}
	const distance = editDistance(scriptWords, transcriptWords);
	const rate = distance / scriptWords.length;
	return {
		rate,
		scriptWords: scriptWords.length,
		transcriptWords: transcriptWords.length,
		ok: rate <= MAX_WORD_ERROR_RATE,
	};
}

/** Split text into sentences (period/question/exclamation boundaries). */
export function sentences(text: string): string[] {
	return text
		.split(/(?<=[.!?])\s+/)
		.map((sentence) => sentence.trim())
		.filter((sentence) => sentence.length > 0);
}

export type MissingSentence = {
	/** The 1-based script line the sentence comes from. */
	line: number;
	sentence: string;
};

export type AlignmentVerdict = {
	/** Sentences whose words were mostly DELETED in the transcript. */
	missing: MissingSentence[];
	/** Total word-level edits (substitutions + deletions + insertions). */
	edits: number;
	scriptWords: number;
};

/**
 * Word-level alignment between script and transcript (Levenshtein with
 * backtrace). The two failure modes the spec separates are judged where
 * they belong:
 * - SUBSTITUTIONS (the model transcribed "YEOWCH" as "Yowch", or rendered
 *   numbers differently) are word errors — they count in the episode WER
 *   gate, not here;
 * - DELETIONS (words the narrator actually skipped) are what makes a
 *   sentence missing: a sentence whose words are at least half deletions
 *   in the alignment is flagged, with its script line, for regeneration.
 */
export function alignSentences(
	scriptLines: ReadonlyArray<{ line: number; text: string }>,
	transcript: string,
): AlignmentVerdict {
	// Tokenize with sentence ownership.
	const scriptText = foldApostrophes(scriptLines.map(({ text }) => text).join(" "));
	const scriptTokens: Array<{ word: string; line: number }> = [];
	for (const { line, text } of scriptLines) {
		for (const word of normalizeWords(foldHyphenCompounds(foldApostrophes(text)))) {
			scriptTokens.push({ word, line });
		}
	}
	const transcriptWords = normalizeWords(
		foldSpaceCompounds(foldHyphenCompounds(foldApostrophes(transcript)), scriptText),
	);

	const n = scriptTokens.length;
	const m = transcriptWords.length;
	// DP[i][j] = edit cost aligning script[i..] with transcript[j..].
	const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
	for (let i = n - 1; i >= 0; i--) {
		dp[i][m] = n - i; // all remaining script words deleted
	}
	for (let j = m - 1; j >= 0; j--) {
		dp[n][j] = m - j; // all remaining transcript words inserted
	}
	for (let i = n - 1; i >= 0; i--) {
		for (let j = m - 1; j >= 0; j--) {
			const sub = dp[i + 1][j + 1] + (scriptTokens[i].word === transcriptWords[j] ? 0 : 1);
			const del = dp[i + 1][j] + 1;
			const ins = dp[i][j + 1] + 1;
			dp[i][j] = Math.min(sub, del, ins);
		}
	}

	// Backtrace, counting deletions per script sentence.
	const deletions = new Map<number, number>();
	const sentenceWords = new Map<number, number>();
	let i = 0;
	let j = 0;
	let edits = 0;
	while (i < n && j < m) {
		const sub = dp[i + 1][j + 1] + (scriptTokens[i].word === transcriptWords[j] ? 0 : 1);
		const del = dp[i + 1][j] + 1;
		if (dp[i][j] === sub) {
			if (scriptTokens[i].word !== transcriptWords[j]) {
				edits += 1;
			}
			i += 1;
			j += 1;
		} else if (dp[i][j] === del) {
			edits += 1;
			const line = scriptTokens[i].line;
			deletions.set(line, (deletions.get(line) ?? 0) + 1);
			i += 1;
		} else {
			// Insertion: a transcript word with no script counterpart.
			edits += 1;
			j += 1;
		}
	}
	for (let k = i; k < n; k++) {
		// Trailing unmatched script words.
		edits += 1;
		const line = scriptTokens[k].line;
		deletions.set(line, (deletions.get(line) ?? 0) + 1);
	}
	for (const { line, text } of scriptLines) {
		sentenceWords.set(line, normalizeWords(foldHyphenCompounds(text)).length);
	}

	// A sentence is missing when at least half its words were deleted
	// (the explicit tolerance: garbled-but-spoken words are WER, skipped
	// words are the failure the spec names).
	const missing: MissingSentence[] = [];
	for (const { line, text } of scriptLines) {
		const len = sentenceWords.get(line) ?? 0;
		const deleted = deletions.get(line) ?? 0;
		if (len > 0 && deleted >= Math.ceil(len / 2)) {
			missing.push({ line, sentence: sentences(text)[0] ?? text });
		}
	}
	return { missing, edits, scriptWords: n };
}

export type LoudnessVerdict = {
	integratedLufs: number;
	truePeakDbtp: number | null;
	ok: boolean;
	problems: string[];
};

/**
 * The bedtime-safe loudness gate: |I − (−16)| ≤ 1 LU, TP ≤ −1.5 dBTP.
 * The gate is the MEASUREMENT, never the intent (design decision 6).
 */
export function checkLoudness(
	integratedLufs: number,
	truePeakDbtp: number | null,
): LoudnessVerdict {
	const problems: string[] = [];
	if (Math.abs(integratedLufs - TARGET_LUFS) > LUFS_TOLERANCE_LU) {
		problems.push(
			`integrated loudness ${integratedLufs.toFixed(1)} LUFS is outside ${TARGET_LUFS} ±${LUFS_TOLERANCE_LU} LU`,
		);
	}
	if (truePeakDbtp !== null && truePeakDbtp > MAX_TRUE_PEAK_DBTP) {
		problems.push(`true peak ${truePeakDbtp.toFixed(2)} dBTP exceeds ${MAX_TRUE_PEAK_DBTP} dBTP`);
	}
	return { integratedLufs, truePeakDbtp, ok: problems.length === 0, problems };
}
