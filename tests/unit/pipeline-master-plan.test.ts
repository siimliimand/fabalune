import { describe, expect, it } from "vitest";
import {
	createManifest,
	type Manifest,
	setStepState,
	upsertItem,
} from "../../pipeline/io/manifest";
import { buildSegmentPlan } from "../../pipeline/steps/master";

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
