import { describe, expect, it } from "vitest";
import {
	addCost,
	checkBatchLimit,
	estimateBatch,
	formatMicros,
	limitRefusalMessage,
	usdToMicros,
} from "../../src/lib/pipeline/cost";
import { priceRequest } from "../../src/lib/pipeline/pricing";

describe("micro-dollar math", () => {
	it("converts USD to integer micro-dollars", () => {
		expect(usdToMicros(1)).toBe(1_000_000);
		expect(usdToMicros(0.0421)).toBe(42_100);
	});

	it("formats for reports", () => {
		expect(formatMicros(42_100)).toBe("$0.042100");
	});
});

describe("estimateBatch", () => {
	it("sums per-request prices", () => {
		const estimate = estimateBatch([
			{ label: "line 1", costMicros: 100 },
			{ label: "line 2", costMicros: 250 },
		]);
		expect(estimate).toBe(350);
	});

	it("ignores null-negative garbage by clamping to zero", () => {
		expect(estimateBatch([{ label: "x", costMicros: -5 }])).toBe(0);
	});

	it("prices a TTS request through the rate table", () => {
		const priced = priceRequest("elevenlabs:tts", "chapter 1 line 3", 1000);
		// 1000 chars × $0.00008 (the verified ElevenLabs list rate) = $0.08 = 80,000 micro-dollars.
		expect(priced.costMicros).toBe(80_000);
	});

	it("fails loudly on an unregistered rate key", () => {
		expect(() => priceRequest("elevenlabs:typo", "x", 10)).toThrow(/no rate registered/);
	});
});

describe("checkBatchLimit (the cost gate)", () => {
	const LIMIT = usdToMicros(25);

	it("allows a batch at or under the limit", () => {
		expect(checkBatchLimit(usdToMicros(24.99), LIMIT)).toEqual({ ok: true });
		expect(checkBatchLimit(LIMIT, LIMIT)).toEqual({ ok: true });
	});

	it("refuses a batch over the limit and reports estimate AND limit", () => {
		const check = checkBatchLimit(usdToMicros(25.01), LIMIT);
		expect(check.ok).toBe(false);
		if (!check.ok) {
			expect(check.estimateMicros).toBe(25_010_000);
			expect(check.limitMicros).toBe(25_000_000);
			expect(limitRefusalMessage(check)).toContain("$25.010000");
			expect(limitRefusalMessage(check)).toContain("$25.000000");
			expect(limitRefusalMessage(check)).toContain("PIPELINE_COST_LIMIT_USD");
		}
	});
});

describe("addCost", () => {
	it("accumulates per-request costs", () => {
		expect(addCost(null, 100)).toBe(100);
		expect(addCost(100, 250)).toBe(350);
	});

	it("keeps a null total when nothing was priced", () => {
		expect(addCost(null, null)).toBeNull();
	});
});
