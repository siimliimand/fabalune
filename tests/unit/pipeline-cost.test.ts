import { describe, expect, it } from "vitest";
import {
	addCost,
	checkBatchLimit,
	estimateBatch,
	formatMicros,
	limitRefusalMessage,
	usdToMicros,
} from "../../src/lib/pipeline/cost";
import { priceLlmUsage, priceRequest } from "../../src/lib/pipeline/pricing";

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

describe("priceLlmUsage (per-model chat rates)", () => {
	it("prices gpt-6.2 Sol at its verified rates ($2/M in, $10/M out)", () => {
		const priced = priceLlmUsage("openai/gpt-6.2-sol", {
			inputTokens: 1_000_000,
			outputTokens: 1_000_000,
		});
		// $2 + $10 = $12 = 12,000,000 micro-dollars.
		expect(priced.costMicros).toBe(12_000_000);
	});

	it("prices gpt-6 Luna at its verified rates ($0.10/M in, $0.50/M out)", () => {
		const priced = priceLlmUsage("openai/gpt-6-luna", {
			inputTokens: 1_000_000,
			outputTokens: 1_000_000,
		});
		// $0.10 + $0.50 = $0.60 = 600,000 micro-dollars.
		expect(priced.costMicros).toBe(600_000);
	});

	it("prices a realistic small call exactly (Sol retell-scale usage)", () => {
		const priced = priceLlmUsage("openai/gpt-6.2-sol", { inputTokens: 6_000, outputTokens: 1_500 });
		// 6000 × $0.000002 + 1500 × $0.00001 = $0.012 + $0.015 = $0.027.
		expect(priced.costMicros).toBe(27_000);
	});

	it("fails loudly on an unregistered model", () => {
		expect(() => priceLlmUsage("openai/gpt-99", { inputTokens: 1, outputTokens: 1 })).toThrow(
			/no rate registered/,
		);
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
