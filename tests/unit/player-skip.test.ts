import { describe, expect, it } from "vitest";
import { skipPosition } from "../../src/lib/player/resume";
import de from "../../src/messages/de.json";
import en from "../../src/messages/en.json";

describe("skipPosition", () => {
	it("moves by the step", () => {
		expect(skipPosition(60, 15, 300)).toBe(75);
		expect(skipPosition(60, -15, 300)).toBe(45);
	});
	it("clamps at the start and at the end", () => {
		expect(skipPosition(5, -15, 300)).toBe(0);
		expect(skipPosition(295, 15, 300)).toBe(300);
	});
	it("only clamps the start while the length is unknown", () => {
		expect(skipPosition(5, 15, Number.NaN)).toBe(20);
		expect(skipPosition(5, -15, Number.NaN)).toBe(0);
	});
});

describe("resume and skip labels", () => {
	it("exist in both languages", () => {
		for (const messages of [en, de]) {
			expect(messages.player.resume).toBeTruthy();
			expect(messages.player.skipBack).toBeTruthy();
			expect(messages.player.skipForward).toBeTruthy();
		}
	});
});
