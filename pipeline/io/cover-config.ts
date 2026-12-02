// Cover configuration files (add-story-covers design decision 2): series
// styles in pipeline/styles/<id>.json and per-story settings + trademark
// checklists in pipeline/covers/<slug>.json — both tracked in git so a
// change shows in review. A story without a settings file uses the house
// style and the generic rules, and the status report warns.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	type CoverSettings,
	type CoverStyle,
	coverSettingsSchema,
	styleSchema,
} from "../../src/lib/pipeline/cover";

const PIPELINE_DIR = join(import.meta.dirname, "..");

export function styleFile(id: string): string {
	return join(PIPELINE_DIR, "styles", `${id}.json`);
}

export function coverSettingsFile(slug: string): string {
	return join(PIPELINE_DIR, "covers", `${slug}.json`);
}

export function loadStyle(id: string): CoverStyle {
	const file = styleFile(id);
	if (!existsSync(file)) {
		throw new Error(`cover style "${id}" not found (expected ${file})`);
	}
	const style = styleSchema.parse(JSON.parse(readFileSync(file, "utf8")));
	if (style.id !== id) {
		throw new Error(`${file} declares id "${style.id}" — the file name and id must match`);
	}
	return style;
}

/** The story's cover settings; `hasChecklist` false → generic rules + status warning. */
export function loadCoverSettings(slug: string): {
	settings: CoverSettings;
	hasChecklist: boolean;
} {
	const file = coverSettingsFile(slug);
	if (!existsSync(file)) {
		return { settings: coverSettingsSchema.parse({}), hasChecklist: false };
	}
	const settings = coverSettingsSchema.parse(JSON.parse(readFileSync(file, "utf8")));
	return { settings, hasChecklist: settings.trademarkChecks.length > 0 };
}

/** A prompt file's body (everything after its `---` line). */
export function readPromptFile(name: string): string {
	return readFileSync(join(PIPELINE_DIR, "prompts", name), "utf8");
}
