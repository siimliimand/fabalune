import { describe, expect, it } from "vitest";
import {
	checkSimilarity,
	findLongestCommonRun,
	normalizeWords,
} from "../../src/lib/pipeline/similarity";

describe("normalizeWords", () => {
	it("lowercases, strips punctuation and collapses whitespace", () => {
		expect(normalizeWords("The Wolf huffed, and PUFFED!\n\n  He blew…")).toEqual([
			"the",
			"wolf",
			"huffed",
			"and",
			"puffed",
			"he",
			"blew",
		]);
	});

	it("keeps apostrophes inside words", () => {
		expect(normalizeWords("I'll huff — and I'll puff")).toEqual([
			"i'll",
			"huff",
			"and",
			"i'll",
			"puff",
		]);
	});
});

describe("findLongestCommonRun", () => {
	it("returns null below the eight-word threshold", () => {
		const retell = normalizeWords("he blew the house down and ran off into the woods");
		const source = normalizeWords("he blew the house down and ate the pig for supper");
		expect(findLongestCommonRun(retell, source)).toBeNull();
	});

	it("finds a run of eight identical consecutive words", () => {
		const shared = "the pig ran as fast as he could to the brick house";
		const retell = normalizeWords(`Once, ${shared}, and then he rested.`);
		const source = normalizeWords(`Long ago, ${shared}, safe at last.`);
		const hit = findLongestCommonRun(retell, source);
		expect(hit).not.toBeNull();
		expect(hit?.words.length).toBeGreaterThanOrEqual(8);
		expect(hit?.words[0]).toBe("the");
	});

	it("prefers the longest of several runs", () => {
		const short = normalizeWords("one two three four five six seven eight nine ten");
		const retell = [...normalizeWords("and then he said"), ...short];
		const source = [...normalizeWords("in the morning she saw"), ...short];
		const hit = findLongestCommonRun(retell, source);
		expect(hit?.words.length).toBe(10);
	});
});

describe("checkSimilarity (the fresh-retellings gate)", () => {
	it("does not flag a genuinely fresh retelling", () => {
		const verdict = checkSimilarity(
			"Three pigs left home one spring morning, each dreaming of a house of his own.",
			"A big bad wolf came to the straw house and huffed and puffed until it fell.",
		);
		expect(verdict).toEqual({ flagged: false, note: null });
	});

	it("flags verbatim copying and quotes the run in the note", () => {
		const source =
			"Not by the hair of my chinny chin chin, said the third little pig, and the wolf jumped off the roof.";
		const retelling = `The third pig was clever. ${source} Everyone cheered for the pigs.`;
		const verdict = checkSimilarity(retelling, source);
		expect(verdict.flagged).toBe(true);
		expect(verdict.note).toContain("consecutive identical words");
		// The note quotes the first eight words of the run (similarity.ts).
		expect(verdict.note).toContain("not by the hair of my chinny chin");
	});

	it("is case- and punctuation-insensitive", () => {
		const source = "The wolf climbed down the chimney and landed in the pot of boiling water.";
		const retelling = "the wolf climbed down the chimney and landed in the pot of boiling water";
		expect(checkSimilarity(retelling, source).flagged).toBe(true);
	});
});
