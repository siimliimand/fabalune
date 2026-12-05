import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
	VoiceSampleControl,
	type VoiceSampleProps,
	type VoiceSampleStrings,
} from "../../src/components/home/VoiceSample";

// The home page's voice-sample control at REST (add-voice-sample tasks
// 4.1/4.5): markup only — the unit project is node (no behavioural DOM), so
// playback, beacons and the one-sound wiring live in e2e/voice-sample.spec.ts.
// createElement rather than JSX: the unit glob is *.test.ts (no JSX
// transform in plain .ts).

const strings: VoiceSampleStrings = {
	hear: "Hear the voices",
	secondsFrom: "{seconds} seconds from “{title}”",
	playA11y: "Play voice sample: {seconds} seconds from “{title}”",
	pauseA11y: "Pause voice sample",
	playingStatus: "Playing the sample",
	pausedStatus: "Sample paused",
	endedStatus: "Sample finished",
	aiNote: "Narrated by AI voices.",
};

const sample: VoiceSampleProps = {
	sampleId: "01M93BT13SN23HPTD8AZZ4F1P8",
	url: "https://media.example.com/samples/en/01m93bt13sn23hptd8azz4f1p8.mp3",
	title: "The Three Little Pigs",
	durationS: 30,
	strings,
};

const render = (props: { sample: VoiceSampleProps | null }) =>
	renderToStaticMarkup(createElement(VoiceSampleControl, props));

describe("VoiceSampleControl", () => {
	it("renders nothing without a live sample (content-catalog “No live sample”)", () => {
		expect(render({ sample: null })).toBe("");
	});

	it("renders the resting one-line control with its stable test hooks", () => {
		const html = render({ sample });
		expect(html).toContain('data-testid="voice-sample"');
		expect(html).toContain('data-testid="voice-sample-play"');
	});

	it("the play control's accessible name includes the length and the tale (task 4.5)", () => {
		const html = render({ sample });
		expect(html).toContain(
			'aria-label="Play voice sample: 30 seconds from “The Three Little Pigs”"',
		);
	});

	it("the visible line names the length and the source tale", () => {
		const html = render({ sample });
		expect(html).toContain("Hear the voices");
		expect(html).toContain("30 seconds from “The Three Little Pigs”");
	});

	it("carries the AI-narration statement and no state text at rest", () => {
		const html = render({ sample });
		expect(html).toContain("Narrated by AI voices.");
		expect(html).not.toContain("Sample finished");
		expect(html).not.toContain("Playing the sample");
		expect(html).not.toContain("Sample paused");
	});

	it("the audio element loads nothing before the press and needs no CORS", () => {
		const html = render({ sample });
		expect(html).toContain('preload="none"');
		expect(html).toContain(`src="${sample.url}"`);
		// No Web Audio graph here: no crossOrigin (the Player's attribute is
		// load-bearing only for its gain graph — design decision 3).
		expect(html).not.toContain("crossorigin");
	});

	it("the progress bar is a thin aria-hidden line that respects reduced motion", () => {
		const html = render({ sample });
		expect(html).toContain("motion-reduce:transition-none");
		expect(html).toContain('aria-hidden="true"');
		// Not a slider: a 30–45 s sample does not need seeking.
		expect(html).not.toContain("<input");
	});
});
