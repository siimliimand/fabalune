import { describe, expect, it } from "vitest";
import { placement } from "../../src/lib/pipeline/placement";

describe("placement (audio-delivery private storage)", () => {
	it("a free chapter goes to public AND private", () => {
		expect(placement(1, 1)).toBe("public+private");
	});

	it("a paid chapter goes to the private bucket only", () => {
		expect(placement(1, 2)).toBe("private-only");
		expect(placement(1, 3)).toBe("private-only");
	});

	it("honours a story with more than one free chapter", () => {
		expect(placement(2, 1)).toBe("public+private");
		expect(placement(2, 2)).toBe("public+private");
		expect(placement(2, 3)).toBe("private-only");
	});

	it("a fully free tale is public+private", () => {
		// free_chapters defaults to 1; a tale is chapter 1.
		expect(placement(1, 1)).toBe("public+private");
	});

	it("a tale is always public+private, even with free_chapters 0 (access-model)", () => {
		expect(placement(0, 1, "tale")).toBe("public+private");
		expect(placement(0, 2, "tale")).toBe("public+private");
	});

	it("a book chapter follows free_chapters", () => {
		expect(placement(0, 1, "book")).toBe("private-only");
		expect(placement(1, 1, "book")).toBe("public+private");
		expect(placement(1, 2, "book")).toBe("private-only");
	});
});
