import { describe, expect, it } from "vitest";
import {
	checkLoudness,
	findMissingSentences,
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
});

describe("findMissingSentences (zero missing)", () => {
	it("finds a skipped sentence and names its script line", () => {
		const missing = findMissingSentences(
			[
				{ line: 1, text: "The first pig built a house of straw." },
				{ line: 2, text: "The wolf knocked on the door. Then he huffed and puffed." },
			],
			"the first pig built a house of straw then he huffed and puffed",
		);
		expect(missing).toEqual([{ line: 2, sentence: "The wolf knocked on the door." }]);
	});

	it("passes a complete transcript regardless of punctuation noise", () => {
		const missing = findMissingSentences(
			[{ line: 1, text: "The wolf climbed down the chimney!" }],
			"the wolf climbed down... the chimney",
		);
		expect(missing).toEqual([]);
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
