import { describe, expect, it } from "vitest";
import { evaluatePublishGates, type PublishFacts } from "../../src/lib/pipeline/publish-gates";

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");

function facts(overrides: Partial<PublishFacts> = {}): PublishFacts {
	return {
		storySlug: "seed-the-three-little-pigs",
		lang: "en",
		aboutMd: words(100),
		editedBy: "Sim",
		englishEditedBy: "Sim",
		restrictedUntil: null,
		nowMs: Date.parse("2026-11-27T00:00:00Z"),
		sourceRecorded: true,
		chapters: [{ chapterNumber: 1, text: words(1000), similarityFlag: false, recap: null }],
		storyKind: "tale",
		lengthOverride: false,
		audio: null,
		...overrides,
	};
}

describe("evaluatePublishGates", () => {
	it("a fully approved tale produces no refusals", () => {
		expect(evaluatePublishGates(facts())).toEqual([]);
	});

	it("refuses without a recorded source, naming the gate", () => {
		const refusals = evaluatePublishGates(facts({ sourceRecorded: false }));
		expect(refusals).toEqual([
			{ gate: "source", detail: expect.stringContaining("no public-domain source recorded") },
		]);
	});

	it("a similarity-flagged chapter blocks outright (rewritten, not overridden)", () => {
		const refusals = evaluatePublishGates(
			facts({
				chapters: [{ chapterNumber: 1, text: words(1000), similarityFlag: true, recap: null }],
			}),
		);
		expect(refusals).toEqual([
			{ gate: "similarity", detail: expect.stringContaining("rewrite it") },
		]);
	});

	it("a missing English editor blocks with the remedy named", () => {
		const refusals = evaluatePublishGates(facts({ englishEditedBy: null }));
		expect(refusals[0]).toEqual({
			gate: "english-editor",
			detail: expect.stringContaining("edited_by"),
		});
	});

	it("an active market restriction blocks with the end date", () => {
		const refusals = evaluatePublishGates(
			facts({ lang: "de", restrictedUntil: Date.parse("2027-01-01T00:00:00Z") }),
		);
		expect(refusals[0].gate).toBe("market-restriction");
		expect(refusals[0].detail).toContain("2027-01-01");
	});

	it("an expired restriction no longer blocks", () => {
		const refusals = evaluatePublishGates(
			facts({ lang: "de", restrictedUntil: Date.parse("2026-01-01T00:00:00Z") }),
		);
		expect(refusals).toEqual([]);
	});

	it("a missing about block is refused; an out-of-range one needs the override", () => {
		expect(evaluatePublishGates(facts({ aboutMd: null }))[0]).toEqual({
			gate: "about-block",
			detail: expect.stringContaining("about this tale"),
		});
		const short = evaluatePublishGates(facts({ aboutMd: words(40) }));
		expect(short[0]).toEqual({
			gate: "about-block",
			detail: expect.stringContaining("40 words"),
		});
		// The length override silences the length flag — but an editor is
		// still required (the override never covers a missing editor).
		const overridden = evaluatePublishGates(
			facts({ aboutMd: words(40), lengthOverride: true, editedBy: null }),
		);
		expect(overridden[0]).toEqual({
			gate: "about-block",
			detail: expect.stringContaining("edited_by"),
		});
	});

	it("out-of-range chapter length is flagged unless overridden", () => {
		const refusals = evaluatePublishGates(
			facts({
				chapters: [{ chapterNumber: 1, text: words(1900), similarityFlag: false, recap: null }],
			}),
		);
		expect(refusals).toEqual([
			{ gate: "chapter-length", detail: expect.stringContaining("1900 words") },
		]);
		expect(
			evaluatePublishGates(
				facts({
					lengthOverride: true,
					chapters: [{ chapterNumber: 1, text: words(1900), similarityFlag: false, recap: null }],
				}),
			),
		).toEqual([]);
	});

	it("episode 2 without a recap is refused", () => {
		const refusals = evaluatePublishGates(
			facts({
				storyKind: "book",
				chapters: [
					{ chapterNumber: 1, text: words(1300), similarityFlag: false, recap: null },
					{ chapterNumber: 2, text: words(1300), similarityFlag: false, recap: null },
				],
			}),
		);
		expect(refusals).toEqual([
			{ gate: "recap", detail: expect.stringContaining("episode 2 has no recap") },
		]);
	});

	it("audio without a sign-off refuses; text-only publishing does not", () => {
		const withAudio = facts({
			audio: [{ chapterNumber: 1, qaPassed: true, approvedBy: null }],
		});
		const refusals = evaluatePublishGates(withAudio);
		expect(refusals).toEqual([
			{ gate: "audio-signoff", detail: expect.stringContaining("--approved-by") },
		]);
		// The same facts with no audio side publish text-only: allowed.
		expect(evaluatePublishGates(facts({ audio: null }))).toEqual([]);
	});

	it("a failed QA keeps the episode out even with a sign-off", () => {
		const refusals = evaluatePublishGates(
			facts({ audio: [{ chapterNumber: 1, qaPassed: false, approvedBy: "Sim" }] }),
		);
		expect(refusals).toEqual([
			{ gate: "audio-qa", detail: expect.stringContaining("quality check") },
		]);
	});

	it("collects EVERY missing approval, not just the first", () => {
		const refusals = evaluatePublishGates(
			facts({
				editedBy: null,
				audio: [
					{ chapterNumber: 1, qaPassed: true, approvedBy: null },
					{ chapterNumber: 2, qaPassed: true, approvedBy: null },
				],
				chapters: [
					{ chapterNumber: 1, text: words(1000), similarityFlag: false, recap: null },
					{ chapterNumber: 2, text: words(1300), similarityFlag: false, recap: null },
				],
				storyKind: "book",
			}),
		);
		const gates = refusals.map((r) => r.gate);
		expect(gates).toContain("about-block");
		expect(gates.filter((gate) => gate === "audio-signoff")).toHaveLength(2);
	});
});
