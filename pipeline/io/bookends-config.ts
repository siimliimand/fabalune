// Per-language bookend settings (add-audio-bookends design decision 3):
// pipeline/bookends/<lang>.json, tracked in git so a change shows in review.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type BookendsSettings, bookendsSettingsSchema } from "../../src/lib/pipeline/bookends";

const BOOKENDS_DIR = join(import.meta.dirname, "..", "bookends");

export function bookendsSettingsFile(lang: string): string {
	return join(BOOKENDS_DIR, `${lang}.json`);
}

export function loadBookendsSettings(lang: string): BookendsSettings {
	const file = bookendsSettingsFile(lang);
	if (!existsSync(file)) {
		throw new Error(`no bookend settings for "${lang}" (expected ${file})`);
	}
	return bookendsSettingsSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}
