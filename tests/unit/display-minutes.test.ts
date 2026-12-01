import { describe, expect, it } from "vitest";
import { displayMinutes } from "../../src/db/queries/content";

describe("displayMinutes (refine-bedtime-ritual task 1.2)", () => {
	it("prefers the narration, rounded to the nearest minute", () => {
		expect(displayMinutes(328, 7)).toBe(5);
		expect(displayMinutes(330, 7)).toBe(6);
		expect(displayMinutes(329, null)).toBe(5);
	});

	it("never shows 0 for a short narration", () => {
		expect(displayMinutes(10, 3)).toBe(1);
	});

	it("falls back to the estimate without a narration", () => {
		expect(displayMinutes(null, 7)).toBe(7);
		expect(displayMinutes(0, 7)).toBe(7);
		expect(displayMinutes(null, null)).toBeNull();
	});
});
