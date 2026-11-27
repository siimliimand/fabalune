import { describe, expect, it } from "vitest";
import {
	checkAboutBlock,
	checkLength,
	checkRecap,
	countWords,
	estimateMinutes,
	recapRequired,
} from "../../src/lib/pipeline/editorial";

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");

describe("countWords", () => {
	it("counts whitespace-separated words", () => {
		expect(countWords("one two\tthree\nfour")).toBe(4);
		expect(countWords("")).toBe(0);
	});
});

describe("checkLength (tale 900–1400, episode 1200–1600)", () => {
	it("a tale inside the range passes", () => {
		expect(checkLength("tale", words(1100)).ok).toBe(true);
	});

	it("a tale outside the range is flagged, never silently passed", () => {
		const short = checkLength("tale", words(800));
		const long = checkLength("tale", words(1900));
		expect(short.ok).toBe(false);
		expect(long.ok).toBe(false);
		expect(short.range).toEqual([900, 1400]);
	});

	it("a book episode uses the wider range", () => {
		expect(checkLength("book", words(1100)).ok).toBe(false);
		expect(checkLength("book", words(1300)).ok).toBe(true);
		expect(checkLength("book", words(1700)).ok).toBe(false);
	});
});

describe("checkAboutBlock (80–150 words)", () => {
	it("accepts a block in range", () => {
		expect(checkAboutBlock(words(100)).ok).toBe(true);
	});

	it("flags an out-of-range block with its word count", () => {
		const verdict = checkAboutBlock(words(60));
		expect(verdict.ok).toBe(false);
		expect(verdict.words).toBe(60);
	});
});

describe("recap gates (episode shape)", () => {
	it("episode 1 never needs a recap", () => {
		expect(recapRequired(1)).toBe(false);
		expect(checkRecap(1, null).ok).toBe(true);
	});

	it("episode 2+ requires a recap sentence", () => {
		expect(recapRequired(2)).toBe(true);
		expect(checkRecap(2, null).ok).toBe(false);
		expect(checkRecap(3, "   ").ok).toBe(false);
		expect(checkRecap(2, "Last time, Dorothy met the Scarecrow.").ok).toBe(true);
	});
});

describe("estimateMinutes", () => {
	it("is words/140 with a one-minute floor", () => {
		expect(estimateMinutes(words(140))).toBe(1);
		expect(estimateMinutes(words(280))).toBe(2);
		expect(estimateMinutes(words(10))).toBe(1);
	});
});
