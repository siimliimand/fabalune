import { describe, expect, it } from "vitest";
import {
	createManifest,
	type Manifest,
	setStepState,
	upsertItem,
} from "../../pipeline/io/manifest";
import {
	buildSegmentPlan,
	compensatedCeilingDbfs,
	LIMITER_CEILING_DBFS,
	LIMITER_CEILING_LINEAR,
	makeupGainDb,
} from "../../pipeline/steps/master";

// ---------------------------------------------------------------------------
// buildSegmentPlan's mode precedence (add-dialogue-voice-default decision 4,
// task 3.2): the voice step's RECORDED mode decides which items build the
// master. The trap this pins: today line items always win, so ONE stray done
// line item would silently master a line prefix over a finished dialogue
// render — and vice versa once dialogue is the default. No recorded mode
// (every archived manifest) keeps the legacy lines-first heuristic.
// ---------------------------------------------------------------------------

const SCRIPT = {
	lines: [
		{ speaker: "Narrator", pause_after_ms: 400 },
		{ speaker: "Wolf", pause_after_ms: 1200 },
	],
};

function lineKey(index: number): string {
	return `voice:ch1:line:${index}`;
}
function chunkKey(index: number): string {
	return `voice:ch1:chunk:${index}`;
}

function manifestWith(options: {
	lineItems?: number;
	chunkItems?: number;
	mode?: "line" | "dialogue";
}): Manifest {
	let manifest = createManifest({
		storySlug: "plan-story",
		lang: "en",
		originLang: "en",
		storyType: "tale",
	});
	for (let index = 1; index <= (options.lineItems ?? 0); index++) {
		manifest = upsertItem(manifest, lineKey(index), {
			status: "done",
			inputHash: `line-${index}`,
			output: {
				segmentKey: `pipeline/plan-story/en/segments/ch1/line-00${index}.mp3`,
				speaker: SCRIPT.lines[index - 1].speaker,
			},
		});
	}
	for (let index = 1; index <= (options.chunkItems ?? 0); index++) {
		manifest = upsertItem(manifest, chunkKey(index), {
			status: "done",
			inputHash: `chunk-${index}`,
			output: { segmentKey: `pipeline/plan-story/en/segments/ch1/chunk-00${index}.mp3` },
		});
	}
	if (options.mode) {
		manifest = setStepState(manifest, "voice", { done: true, mode: options.mode });
	}
	return manifest;
}

describe("buildSegmentPlan mode precedence", () => {
	it("no recorded mode: line items win (the legacy heuristic — archived manifests)", () => {
		const entries = buildSegmentPlan(manifestWith({ lineItems: 2, chunkItems: 1 }), 1, SCRIPT);
		expect(entries.map((entry) => entry.lineIndex)).toEqual([1, 2]);
		expect(entries[0].segmentKey).toContain("line-001.mp3");
		expect(entries[0].pauseAfterMs).toBe(400);
	});

	it("no recorded mode and no line items: chunk items are the legacy fallback", () => {
		const entries = buildSegmentPlan(manifestWith({ chunkItems: 1 }), 1, SCRIPT);
		expect(entries).toHaveLength(1);
		expect(entries[0].lineIndex).toBeNull();
		expect(entries[0].speaker).toBe("dialogue");
		expect(entries[0].segmentKey).toContain("chunk-001.mp3");
	});

	it("THE TRAP, dialogue side: a stray done line item does NOT win over a completed dialogue render", () => {
		const entries = buildSegmentPlan(
			manifestWith({ lineItems: 2, chunkItems: 1, mode: "dialogue" }),
			1,
			SCRIPT,
		);
		expect(entries).toHaveLength(1);
		expect(entries[0].segmentKey).toContain("chunk-001.mp3");
		expect(entries.every((entry) => entry.lineIndex === null)).toBe(true);
	});

	it("THE TRAP, line side: chunk items do NOT win over a completed line render", () => {
		const entries = buildSegmentPlan(
			manifestWith({ lineItems: 2, chunkItems: 1, mode: "line" }),
			1,
			SCRIPT,
		);
		expect(entries).toHaveLength(2);
		expect(entries.map((entry) => entry.segmentKey)).toEqual([
			"pipeline/plan-story/en/segments/ch1/line-001.mp3",
			"pipeline/plan-story/en/segments/ch1/line-002.mp3",
		]);
	});

	it("mode dialogue with no chunk items: an empty plan (runMaster refuses loudly)", () => {
		expect(buildSegmentPlan(manifestWith({ lineItems: 2, mode: "dialogue" }), 1, SCRIPT)).toEqual(
			[],
		);
	});

	it("mode line with no line items: an empty plan (runMaster refuses loudly)", () => {
		expect(buildSegmentPlan(manifestWith({ chunkItems: 1, mode: "line" }), 1, SCRIPT)).toEqual([]);
	});
});

describe("makeupGainDb (the true-peak-safety amendment, 2026-11-30)", () => {
	it("centers a loudnorm output that landed below target", () => {
		// The observed failure: pass 2's TP clamp landed −17.1 LUFS — the
		// makeup is the exact distance to center.
		expect(makeupGainDb(-17.1, -16)).toBeCloseTo(1.1, 5);
	});

	it("pulls down an output above target", () => {
		expect(makeupGainDb(-15.2, -16)).toBeCloseTo(-0.8, 5);
	});

	it("is a no-op within the encode variance band", () => {
		expect(makeupGainDb(-16.03, -16)).toBe(0);
		expect(makeupGainDb(-15.98, -16)).toBe(0);
	});

	it("the limiter ceiling keeps post-codec true peaks inside the QA bar", () => {
		// −2.5 dBFS sample ceiling: the 96 kbps MP3 decode adds ~0.9 dB of
		// codec + intersample overshoot, so the post-codec true peak lands
		// ≈ −1.6 dBTP — under the −1.5 gate (measured, 2026-11-30).
		expect(LIMITER_CEILING_DBFS).toBe(-2.5);
		expect(LIMITER_CEILING_LINEAR).toBeCloseTo(10 ** (-2.5 / 20), 5);
	});
});

describe("compensatedCeilingDbfs (the codec-overshoot re-cap, chain v3)", () => {
	it("compensates the measured overshoot of the Little Red Riding Hood encode", () => {
		// The real failure (2026-12-01): ceiling −2.5, the dialogue-dense
		// encode added +1.4 dB, the master measured −1.08 dBTP — over the
		// −1.5 bar. The retry ceiling subtracts the added amount again plus
		// the margin; the predicted re-encode lands ≈ −2.7 dBTP.
		const ceiling = compensatedCeilingDbfs(-2.5, -1.08);
		expect(ceiling).toBeCloseTo(-4.12, 5);
		expect(ceiling + (-1.08 - -2.5)).toBeLessThan(-1.5); // predicted encode under the bar
	});

	it("compensates the Hansel-sized overshoot", () => {
		// +0.9 dB of overshoot from −2.5 → −1.6 dBTP: still under the bar,
		// so no retry fires — but the arithmetic stays correct if it did.
		const ceiling = compensatedCeilingDbfs(-2.5, -1.6);
		expect(ceiling).toBeCloseTo(-3.6, 5);
	});

	it("always lands strictly under the bar it just missed", () => {
		// Whatever the overshoot, predicted re-encode = newCeiling + added
		// = ceiling − margin < −1.5.
		for (const encoded of [-1.0, -1.3, -1.49]) {
			const ceiling = compensatedCeilingDbfs(-2.5, encoded);
			expect(ceiling + (encoded - -2.5)).toBeLessThanOrEqual(-1.5 - 0.19);
		}
	});
});
