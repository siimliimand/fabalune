import { describe, expect, it } from "vitest";
import { type ParsedRange, parseRangeHeader } from "../../src/lib/range";

// 500 bytes: ranges 0..499.
const SIZE = 500;

const range = parseRangeHeader; // alias keeps the assertions below terse

const expectRange = (parsed: ParsedRange, start: number, end: number) => {
	expect(parsed).toEqual({ kind: "range", range: { start, end } });
};

describe("parseRangeHeader — absence", () => {
	it("treats a missing header as none", () => {
		expect(range(null, SIZE)).toEqual({ kind: "none" });
		expect(range(undefined, SIZE)).toEqual({ kind: "none" });
	});

	it("treats an empty header string as none", () => {
		expect(range("", SIZE)).toEqual({ kind: "none" });
		expect(range("   ", SIZE)).toEqual({ kind: "none" });
	});
});

describe("parseRangeHeader — start-end", () => {
	it("parses a plain range", () => {
		expectRange(range("bytes=0-99", SIZE), 0, 99);
		expectRange(range("bytes=100-199", SIZE), 100, 199);
	});

	it("parses the bytes=0-1 probe", () => {
		expectRange(range("bytes=0-1", SIZE), 0, 1);
	});

	it("parses a single-byte range", () => {
		expectRange(range("bytes=499-499", SIZE), 499, 499);
	});

	it("clamps end to size-1", () => {
		expectRange(range("bytes=0-499", SIZE), 0, 499);
		expectRange(range("bytes=250-99999", SIZE), 250, 499);
	});

	it("is unsatisfiable when start >= size", () => {
		expect(range("bytes=500-600", SIZE)).toEqual({ kind: "unsatisfiable", size: SIZE });
		expect(range("bytes=500-", SIZE)).toEqual({ kind: "unsatisfiable", size: SIZE });
	});
});

describe("parseRangeHeader — open-ended", () => {
	it("runs to size-1", () => {
		expectRange(range("bytes=450-", SIZE), 450, 499);
		expectRange(range("bytes=499-", SIZE), 499, 499);
	});

	it("serves the whole file from 0", () => {
		expectRange(range("bytes=0-", SIZE), 0, 499);
	});
});

describe("parseRangeHeader — suffix", () => {
	it("takes the last N bytes", () => {
		expectRange(range("bytes=-10", SIZE), 490, 499);
		expectRange(range("bytes=-1", SIZE), 499, 499);
	});

	it("yields the whole file when N equals size", () => {
		expectRange(range("bytes=-500", SIZE), 0, 499);
	});

	it("yields the whole file when N exceeds size (RFC 9110 §14.1.2)", () => {
		expectRange(range("bytes=-501", SIZE), 0, 499);
		expectRange(range("bytes=-100000", SIZE), 0, 499);
	});

	it("is unsatisfiable for a zero suffix", () => {
		expect(range("bytes=-0", SIZE)).toEqual({ kind: "unsatisfiable", size: SIZE });
	});
});

describe("parseRangeHeader — unit", () => {
	it("accepts the unit case-insensitively", () => {
		expectRange(range("BYTES=0-99", SIZE), 0, 99);
		expectRange(range("Bytes=0-99", SIZE), 0, 99);
	});

	it("rejects a foreign unit", () => {
		expect(range("items=0-99", SIZE)).toEqual({ kind: "invalid" });
	});

	it("rejects a header without a unit separator", () => {
		expect(range("0-99", SIZE)).toEqual({ kind: "invalid" });
	});
});

describe("parseRangeHeader — multiple ranges", () => {
	it("reports multi so the handler serves the whole file", () => {
		expect(range("bytes=0-1,5-9", SIZE)).toEqual({ kind: "multi" });
		expect(range("bytes=0-1,-3", SIZE)).toEqual({ kind: "multi" });
	});

	it("reports multi even when a later spec would be unsatisfiable", () => {
		expect(range("bytes=0-5,900-", SIZE)).toEqual({ kind: "multi" });
	});
});

describe("parseRangeHeader — malformed", () => {
	it("rejects junk specs", () => {
		for (const header of [
			"bytes=abc",
			"bytes=-",
			"bytes=5-1",
			"bytes=1e3-",
			"bytes=+5",
			"bytes=0 - 99",
		]) {
			expect(range(header, SIZE)).toEqual({ kind: "invalid" });
		}
	});

	it("rejects an empty spec list", () => {
		expect(range("bytes=", SIZE)).toEqual({ kind: "invalid" });
	});

	it("rejects empty specs around commas", () => {
		expect(range("bytes=0-1,", SIZE)).toEqual({ kind: "invalid" });
		expect(range("bytes=,0-1", SIZE)).toEqual({ kind: "invalid" });
	});
});

describe("parseRangeHeader — leniency and boundaries", () => {
	it("tolerates outer whitespace (OWS) around the spec", () => {
		expectRange(range("bytes= 0-99", SIZE), 0, 99);
	});

	it("is unsatisfiable for any range on an empty representation", () => {
		expect(range("bytes=0-", 0)).toEqual({ kind: "unsatisfiable", size: 0 });
		expect(range("bytes=-5", 0)).toEqual({ kind: "unsatisfiable", size: 0 });
	});

	it("resolves against the given size, not a fixed one", () => {
		expectRange(range("bytes=0-1", 2), 0, 1);
		expectRange(range("bytes=0-1", 1), 0, 0);
	});
});
