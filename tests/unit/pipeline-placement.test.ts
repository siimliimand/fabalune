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
});
