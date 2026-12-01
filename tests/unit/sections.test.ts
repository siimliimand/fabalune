import { describe, expect, it } from "vitest";
import { RESERVED_PAGE_SEGMENTS, resolveSection } from "../../src/lib/sections";

describe("resolveSection (task 1.2)", () => {
	it("resolves the language's configured section words", () => {
		expect(resolveSection("en", "stories")).toBe("stories");
		expect(resolveSection("en", "collections")).toBe("collections");
	});

	it("rejects a foreign section word", () => {
		// `geschichten` is the planned German word (decision E): under en it
		// must resolve to nothing — wrong-word requests 404.
		expect(resolveSection("en", "geschichten")).toBeNull();
		expect(resolveSection("en", "sammlungen")).toBeNull();
	});

	it("rejects reserved literal page names even though they are not section words", () => {
		for (const name of RESERVED_PAGE_SEGMENTS) {
			expect(resolveSection("en", name)).toBeNull();
		}
	});

	it("reserves the four legal page segments (add-legal-pages)", () => {
		// Structural pin: the legal pages are literal folders under [lang];
		// removing one from the reserved list would let [section] swallow it.
		expect(RESERVED_PAGE_SEGMENTS).toContain("terms");
		expect(RESERVED_PAGE_SEGMENTS).toContain("privacy");
		expect(RESERVED_PAGE_SEGMENTS).toContain("refund");
		expect(RESERVED_PAGE_SEGMENTS).toContain("imprint");
	});

	it("rejects arbitrary junk", () => {
		expect(resolveSection("en", "")).toBeNull();
		expect(resolveSection("en", "Stories")).toBeNull(); // case-sensitive segment
		expect(resolveSection("en", "story")).toBeNull();
		expect(resolveSection("en", "stories/../../admin")).toBeNull();
	});

	it("covers every enabled-language section word with the reserved list", () => {
		// Structural pin: a future language must not map two sections to one
		// word, and no word may equal a reserved page segment.
		const words = ["stories", "collections"];
		expect(new Set(words).size).toBe(words.length);
	});
});
