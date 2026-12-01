import { describe, expect, it } from "vitest";
import {
	alignSentences,
	checkLoudness,
	MAX_WORD_ERROR_RATE,
	sentences,
	wordErrorRate,
} from "../../src/lib/pipeline/qa-metrics";

describe("wordErrorRate (≤ 2%)", () => {
	it("an exact transcript passes at rate 0", () => {
		const verdict = wordErrorRate("The wolf huffed and puffed.", "the wolf huffed and puffed");
		expect(verdict.rate).toBe(0);
		expect(verdict.ok).toBe(true);
	});

	it("small transcription noise stays within tolerance", () => {
		// One wrong word in 52 (1.9%) — the 2% tolerance is episode-level.
		const script =
			"the third little pig built his house of bricks because he knew the wolf would come and the wolf did come in the night but the brick house stood strong and the pig stayed safe inside until morning came again and the sun warmed the fields where the pigs played happily together";
		const transcript =
			"the third little pig built his house of bricks because he knew the wolf would come and the wolf did come in the night but the brick house stood strong and the pig stayed safe inside until morning came and the sun warmed the fields where the pigs played happily together";
		const verdict = wordErrorRate(script, transcript);
		expect(verdict.rate).toBeLessThanOrEqual(MAX_WORD_ERROR_RATE);
		expect(verdict.ok).toBe(true);
	});

	it("a garbled transcript fails", () => {
		const verdict = wordErrorRate(
			"the wolf huffed and puffed and blew the house down",
			"something entirely different happened here instead today",
		);
		expect(verdict.ok).toBe(false);
	});

	it("an empty script never passes vacuously", () => {
		expect(wordErrorRate("", "words words words").ok).toBe(false);
	});

	it("a hyphenated compound matches the transcript's solid form (the grown-ups case)", () => {
		// The narrator says one word; Scribe writes "grownups". The fold must
		// not charge a phantom substitution per occurrence (2026-11-30: three
		// "grown-ups" were exactly the 2.1% that failed a 1117-word episode).
		const script =
			"The grown-ups left them beside a little fire. The grown-ups made the same plan. Deep in the woods, the grown-ups left them again.";
		const transcript =
			"the grownups left them beside a little fire the grownups made the same plan deep in the woods the grownups left them again";
		const verdict = wordErrorRate(script, transcript);
		expect(verdict.rate).toBe(0);
		expect(verdict.ok).toBe(true);
	});

	it("a real substitution still counts after the hyphen fold", () => {
		const verdict = wordErrorRate(
			"The grown-ups left them beside a little fire.",
			"the grownups left them beside a little lake",
		);
		expect(verdict.ok).toBe(false);
	});

	it("a space-split proper name matches the script's solid form (the Red Cap case)", () => {
		// Scribe wrote the heroine's name as two words at all 24 occurrences
		// (2026-12-01: exactly the 7.0% that failed a word-perfect read).
		const script =
			"Soon everyone called her Little Redcap. Redcap settled her cap. Redcap picked bluebells. Redcap told Grandma.";
		const transcript =
			"soon everyone called her Little Red Cap. Red Cap settled her cap. Red Cap picked bluebells. Red Cap told Grandma.";
		const verdict = wordErrorRate(script, transcript);
		expect(verdict.rate).toBe(0);
		expect(verdict.ok).toBe(true);
	});

	it("the space fold never merges ordinary prose beside a solid script word", () => {
		// "a cross" beside script "across": lowercase halves are prose, and a
		// real wording difference must still fail.
		const script = "He walked across the bridge. She held a cross of wood.";
		const transcript = "he walked a cross the bridge she held a cross of wood";
		const verdict = wordErrorRate(script, transcript);
		expect(verdict.ok).toBe(false);
	});

	it("the space fold never merges across a sentence boundary", () => {
		// "…saw Little Red. Cap smiled." — the period between the halves is a
		// sentence boundary; without the guard the pair would fold (the
		// merged form "Redcap" IS a script word) and mask two real misses.
		const script = "She saw Little Redcap. Redcap smiled at her.";
		const transcript = "she saw Little Red. Cap smiled at her";
		const verdict = wordErrorRate(script, transcript);
		expect(verdict.ok).toBe(false);
		// The same read with the name intact passes.
		const fixed = wordErrorRate(script, "she saw Little Redcap. Redcap smiled at her");
		expect(fixed.rate).toBe(0);
	});

	it("the space fold requires the merged form to exist in the script", () => {
		// A split whose merge is NOT a script word stays two words and fails
		// as the transcription error it is.
		const script = "Redcap walked into the wood.";
		const transcript = "Rat Cap walked into the wood";
		expect(wordErrorRate(script, transcript).ok).toBe(false);
	});

	it("a possessive with an ASCII apostrophe matches the script's typographic one", () => {
		// Scribe writes Redcap's; the script writes Redcap’s (2026-12-01:
		// the last phantom behind the 2.4% that remained after the name fold).
		const script = "Redcap’s mother tucked cake into a basket. Redcap’s cap suited her.";
		const transcript = "Redcap's mother tucked cake into a basket. Redcap's cap suited her.";
		const verdict = wordErrorRate(script, transcript);
		expect(verdict.rate).toBe(0);
		expect(verdict.ok).toBe(true);
	});
});

describe("alignSentences (zero missing, via word alignment)", () => {
	const scriptLines = [
		{ line: 1, text: "The first pig built a house of straw." },
		{ line: 2, text: "The wolf knocked on the door. Then he huffed and puffed." },
	];

	it("finds a skipped sentence and names its script line", () => {
		// Sentence 1 fully deleted from the transcript.
		const result = alignSentences(
			scriptLines,
			"the wolf knocked on the door then he huffed and puffed",
		);
		expect(result.missing).toEqual([
			{ line: 1, sentence: "The first pig built a house of straw." },
		]);
	});

	it("passes when every word is spoken, even with substitutions", () => {
		// YEOWCH→Yowch and six→6 are SUBSTITUTIONS — WER, not missing.
		const result = alignSentences(
			[{ line: 1, text: "YEOWCH! I will meet you at six o'clock." }],
			"Yowch I will meet you at 6 o'clock",
		);
		expect(result.missing).toEqual([]);
		expect(result.edits).toBeGreaterThan(0);
	});

	it("passes compound-word spelling variants (goodnight vs good night)", () => {
		const result = alignSentences(
			[{ line: 1, text: "Goodnight, little pigs. Goodnight, wolf." }],
			"good night little pigs good night wolf",
		);
		expect(result.missing).toEqual([]);
	});

	it("flags a sentence when its words are dropped (deletions, not substitutions)", () => {
		// Five of eight words simply absent from the audio.
		const result = alignSentences(
			[{ line: 1, text: "one two three four five six seven eight" }],
			"one two three",
		);
		expect(result.missing).toHaveLength(1);
	});

	it("passes a complete transcript regardless of punctuation noise", () => {
		const result = alignSentences(
			[{ line: 1, text: "The wolf climbed down the chimney!" }],
			"the wolf climbed down... the chimney",
		);
		expect(result.missing).toEqual([]);
	});
});

describe("sentences", () => {
	it("splits on sentence boundaries", () => {
		expect(sentences("One. Two? Three! Four")).toEqual(["One.", "Two?", "Three!", "Four"]);
	});
});

describe("checkLoudness (−16 LUFS ±1, TP ≤ −1.5)", () => {
	it("accepts the spec's in-tolerance example", () => {
		const verdict = checkLoudness(-16.3, -1.8);
		expect(verdict.ok).toBe(true);
		expect(verdict.problems).toEqual([]);
	});

	it("rejects the spec's too-loud example with the measurement named", () => {
		const verdict = checkLoudness(-13, -0.9);
		expect(verdict.ok).toBe(false);
		expect(verdict.problems[0]).toContain("-13.0 LUFS");
		expect(verdict.problems[1]).toContain("dBTP");
	});

	it("tolerates a missing true-peak measurement but still checks loudness", () => {
		expect(checkLoudness(-16, null).ok).toBe(true);
		expect(checkLoudness(-20, null).ok).toBe(false);
	});
});
