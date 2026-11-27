/**
 * The status ladder (content-pipeline "Ordered steps with approvals" and the
 * ADDED "Pipeline status report"): the ordered steps a (story, language)
 * moves through, what each step reports, and how `status` computes the
 * furthest incomplete step and its blocker.
 *
 * Order matters: the ladder is the pipeline's spine — localization and audio
 * steps must not run before the English master is approved, and publish is
 * last. `localize` applies only to non-origin languages, so `stepsFor`
 * omits it for the origin language.
 */

export const PIPELINE_STEPS = [
	"source",
	"retell",
	"script",
	"voice",
	"master",
	"qa",
	"publish",
] as const;

export type StepName = (typeof PIPELINE_STEPS)[number];

/** `localize` sits between retell and script for non-origin languages. */
export const LOCALIZE_STEP = "localize" as const;
export type LocalizeStep = typeof LOCALIZE_STEP;
/** The ladder including localize, in order. */
export const ALL_STEPS = [
	"source",
	"retell",
	"localize",
	"script",
	"voice",
	"master",
	"qa",
	"publish",
] as const;
export type AllStepName = (typeof ALL_STEPS)[number];

export function isLocalizable(originLang: string, lang: string): boolean {
	return originLang !== lang;
}

/** The ordered ladder for one language of a story. */
export function stepsFor(originLang: string, lang: string): readonly AllStepName[] {
	return isLocalizable(originLang, lang)
		? ALL_STEPS
		: ALL_STEPS.filter((step) => step !== LOCALIZE_STEP);
}

export function nextStep(steps: readonly AllStepName[], after: AllStepName): AllStepName | null {
	const index = steps.indexOf(after);
	return index >= 0 && index + 1 < steps.length ? steps[index + 1] : null;
}

/**
 * Why a step cannot proceed — the status report names the blocker, not just
 * the step (content-pipeline "Pipeline status report": a missing approval, a
 * failed item or an unmet gate).
 */
export type Blocker =
	| { kind: "not_started" }
	| { kind: "waiting_owner"; detail: string }
	| { kind: "failed_item"; detail: string }
	| { kind: "unmet_gate"; detail: string };

export type StepReport = {
	readonly step: AllStepName;
	readonly done: boolean;
	readonly blocker: Blocker | null;
};

/**
 * The furthest incomplete step and its blocker from per-step done flags.
 * `null` means every step is done — nothing waits.
 */
export function furthestIncomplete(
	reports: Readonly<Record<AllStepName, StepReport>>,
): StepReport | null {
	for (const step of ALL_STEPS) {
		const report = reports[step];
		if (report && !report.done) {
			return report;
		}
	}
	return null;
}
