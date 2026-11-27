import { describe, expect, it } from "vitest";
import {
	furthestIncomplete,
	isLocalizable,
	nextStep,
	type StepReport,
	stepsFor,
} from "../../src/lib/pipeline/status-ladder";

function report(
	step: StepReport["step"],
	done: boolean,
	blocker: StepReport["blocker"] = null,
): StepReport {
	return { step, done, blocker };
}

function ladder(
	_overrides: Partial<Record<StepReport["step"], StepReport>>,
): Record<StepReport["step"], StepReport> {
	const all = [
		"source",
		"retell",
		"localize",
		"script",
		"voice",
		"master",
		"qa",
		"publish",
	] as const;
	return Object.fromEntries(all.map((step) => [step, report(step, true)])) as Record<
		StepReport["step"],
		StepReport
	>;
}

describe("stepsFor", () => {
	it("omits localize for the origin language", () => {
		expect(stepsFor("en", "en")).toEqual([
			"source",
			"retell",
			"script",
			"voice",
			"master",
			"qa",
			"publish",
		]);
	});

	it("includes localize for a target language", () => {
		expect(stepsFor("en", "de")[2]).toBe("localize");
		expect(stepsFor("en", "de")).toHaveLength(8);
	});

	it("isLocalizable mirrors that", () => {
		expect(isLocalizable("en", "en")).toBe(false);
		expect(isLocalizable("en", "de")).toBe(true);
	});
});

describe("nextStep", () => {
	it("returns the step after the given one", () => {
		expect(nextStep(stepsFor("en", "de"), "retell")).toBe("localize");
		expect(nextStep(stepsFor("en", "en"), "retell")).toBe("script");
	});

	it("returns null after the last step", () => {
		expect(nextStep(stepsFor("en", "en"), "publish")).toBeNull();
	});
});

describe("furthestIncomplete (the status report's spine)", () => {
	it("returns the first incomplete step", () => {
		const reports = ladder({});
		reports.script = report("script", false, {
			kind: "waiting_owner",
			detail: "audio sign-off missing for ch1",
		});
		const waiting = furthestIncomplete(reports);
		expect(waiting?.step).toBe("script");
		expect(waiting?.blocker).toEqual({
			kind: "waiting_owner",
			detail: "audio sign-off missing for ch1",
		});
	});

	it("returns null when every step is done", () => {
		expect(furthestIncomplete(ladder({}))).toBeNull();
	});
});
