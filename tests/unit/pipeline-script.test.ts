import { describe, expect, it } from "vitest";
import {
	findCastConflicts,
	findMixedVoiceLines,
	findUncalmLines,
	findUnknownSpeakers,
	parseSpeakerScript,
	type SpeakerScript,
	validateScript,
} from "../../src/lib/pipeline/script";

const VALID: SpeakerScript = {
	lines: [
		{ speaker: "Narrator", tone: "warm", pause_after_ms: 600, text: "Once upon a time." },
		{ speaker: "Pig", tone: "cheerful", pause_after_ms: 0, text: "“I will build a house.”" },
	],
};

describe("parseSpeakerScript", () => {
	it("accepts a valid script", () => {
		const script = parseSpeakerScript(VALID);
		expect(script.lines).toHaveLength(2);
	});

	it("rejects a pause over the 5 s cap (plan §7.7)", () => {
		const loud = {
			lines: [{ speaker: "Narrator", tone: "warm", pause_after_ms: 6000, text: "Hi." }],
		};
		expect(() => parseSpeakerScript(loud)).toThrow();
	});

	it("rejects a negative pause and an empty line", () => {
		expect(() =>
			parseSpeakerScript({
				lines: [{ speaker: "Narrator", tone: "warm", pause_after_ms: -1, text: "Hi." }],
			}),
		).toThrow();
		expect(() =>
			parseSpeakerScript({
				lines: [{ speaker: "Narrator", tone: "warm", pause_after_ms: 0, text: "" }],
			}),
		).toThrow();
	});

	it("rejects a script with no lines", () => {
		expect(() => parseSpeakerScript({ lines: [] })).toThrow();
	});
});

describe("findUncalmLines (calm delivery)", () => {
	it("names shouting lines with their 1-based number", () => {
		const script = parseSpeakerScript({
			lines: [
				{ speaker: "Wolf", tone: "calm", pause_after_ms: 0, text: "Little pig." },
				{ speaker: "Wolf", tone: "shouting", pause_after_ms: 0, text: "LET ME IN!" },
				{ speaker: "Pig", tone: "screaming", pause_after_ms: 0, text: "No!" },
			],
		});
		const offenders = findUncalmLines(script);
		expect(offenders).toEqual([
			{ line: 2, tone: "shouting" },
			{ line: 3, tone: "screaming" },
		]);
	});

	it("accepts calm tones", () => {
		expect(findUncalmLines(VALID)).toEqual([]);
	});
});

describe("findMixedVoiceLines (one voice per line)", () => {
	it("flags narration glued to a character's quote", () => {
		const script = parseSpeakerScript({
			lines: [
				{
					speaker: "Hansel",
					tone: "curious",
					pause_after_ms: 300,
					text: "“I have an idea,” he whispered.",
				},
			],
		});
		expect(findMixedVoiceLines(script)).toEqual([
			{ line: 1, speaker: "Hansel", remainder: "he whispered" },
		]);
	});

	it("accepts a character line that is only quoted speech", () => {
		const script = parseSpeakerScript({
			lines: [
				{
					speaker: "Gretel",
					tone: "gentle",
					pause_after_ms: 300,
					text: "“Duck, dear duck, could you take us across?”",
				},
			],
		});
		expect(findMixedVoiceLines(script)).toEqual([]);
	});

	it("never flags Narrator lines — they carry the narration", () => {
		const script = parseSpeakerScript({
			lines: [
				{
					speaker: "Narrator",
					tone: "warm",
					pause_after_ms: 0,
					text: "“Tap, tap,” called a voice inside. The witch turned and bent to open the cupboard.",
				},
			],
		});
		expect(findMixedVoiceLines(script)).toEqual([]);
	});

	it("strips German „…“ quote pairs (a German narration remainder still flags)", () => {
		// The de-Hänsel-und-Gretel case: the German closing “ is the English
		// opening “, so the English-only pass mispairs across quotes.
		const script = parseSpeakerScript({
			lines: [
				{
					speaker: "Hexe",
					tone: "curious",
					pause_after_ms: 300,
					text: "„Nein, da ist der Brotkasten.“ Die Hexe drehte sich um.",
				},
				{
					speaker: "Narrator",
					tone: "warm",
					pause_after_ms: 300,
					text: "„Das Essen reicht nicht“, sagten die Kinder.",
				},
			],
		});
		expect(findMixedVoiceLines(script)).toEqual([
			{ line: 1, speaker: "Hexe", remainder: "Die Hexe drehte sich um" },
		]);
	});

	it("validateScript names the mixed line as a problem", () => {
		const bad = {
			lines: [{ speaker: "Pig", tone: "cheerful", pause_after_ms: 0, text: "“No,” said the pig." }],
		};
		const result = validateScript(bad, [{ character: "Pig", voiceId: "v1" }]);
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.problems).toContainEqual({
				kind: "mixed_voice_line",
				line: 1,
				speaker: "Pig",
				remainder: "said the pig",
			});
		}
	});
});

describe("findUnknownSpeakers (cast membership)", () => {
	it("names speakers outside the cast with their line", () => {
		const unknown = findUnknownSpeakers(VALID, ["Narrator"]);
		expect(unknown).toEqual([{ line: 2, speaker: "Pig" }]);
	});

	it("passes when every speaker is a cast member", () => {
		expect(findUnknownSpeakers(VALID, ["Narrator", "Pig"])).toEqual([]);
	});
});

describe("findCastConflicts (cast consistency)", () => {
	it("flags a character mapped to two voices", () => {
		const conflicts = findCastConflicts([
			{ character: "Pig", voiceId: "voice-a" },
			{ character: "Narrator", voiceId: "voice-b" },
			{ character: "Pig", voiceId: "voice-c" },
		]);
		expect(conflicts).toEqual([{ character: "Pig", voiceIds: ["voice-a", "voice-c"] }]);
	});

	it("passes a consistent cast", () => {
		expect(
			findCastConflicts([
				{ character: "Pig", voiceId: "voice-a" },
				{ character: "Pig", voiceId: "voice-a" },
			]),
		).toEqual([]);
	});
});

describe("validateScript (the full gate)", () => {
	it("passes a valid script against its cast", () => {
		const result = validateScript(VALID, [
			{ character: "Narrator", voiceId: "v1" },
			{ character: "Pig", voiceId: "v2" },
		]);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.script.lines).toHaveLength(2);
		}
	});

	it("collects every problem instead of stopping at the first", () => {
		const bad = parseSpeakerScript({
			lines: [
				{ speaker: "Narrator", tone: "shouting", pause_after_ms: 0, text: "Hi." },
				{ speaker: "Ghost", tone: "calm", pause_after_ms: 0, text: "“Boo.”" },
			],
		});
		const result = validateScript(bad, [{ character: "Narrator", voiceId: "v1" }]);
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.problems).toHaveLength(2);
			expect(result.problems[0]).toEqual({ kind: "uncalm_tone", line: 1, tone: "shouting" });
			expect(result.problems[1]).toEqual({ kind: "unknown_speaker", line: 2, speaker: "Ghost" });
		}
	});

	it("reports a cast conflict on an otherwise clean script", () => {
		const result = validateScript(VALID, [
			{ character: "Narrator", voiceId: "v1" },
			{ character: "Pig", voiceId: "v2" },
			{ character: "Pig", voiceId: "v3" },
		]);
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.problems).toContainEqual({
				kind: "cast_conflict",
				character: "Pig",
				voiceIds: ["v2", "v3"],
			});
		}
	});
});
