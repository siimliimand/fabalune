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
	const scriptWords = normalizeWords(scriptText);
	const transcriptWords = normalizeWords(transcript);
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

/**
 * Zero missing sentences: every script sentence must appear in the
 * transcript after normalization. Offenders carry their script line so the
 * failure lists the lines to regenerate (the spec's scenario).
 */
export function findMissingSentences(
	scriptLines: ReadonlyArray<{ line: number; text: string }>,
	transcript: string,
): MissingSentence[] {
	// Normalized transcript as a word list, and a joined string for substring checks.
	const normalizedWords = normalizeWords(transcript);
	const haystack = normalizedWords.join(" ");
	const missing: MissingSentence[] = [];
	for (const { line, text } of scriptLines) {
		for (const sentence of sentences(text)) {
			const needle = normalizeWords(sentence).join(" ");
			if (needle.length > 0 && !haystack.includes(needle)) {
				missing.push({ line, sentence });
			}
		}
	}
	return missing;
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
