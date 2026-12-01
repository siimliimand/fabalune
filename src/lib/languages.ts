/**
 * Single source of truth for the enabled site languages.
 *
 * Localization is rolled out market by market (docs/ — language priority
 * research), and a language version is indexed only after a native reviewer
 * signs off (AGENTS.md editorial rules): unreviewed languages are never
 * enabled here. German enabled 2026-12-01 (owner decision, decision C —
 * Sandmann is the German reviewer of record; hansel-and-gretel is the first
 * German title).
 */
export const ENABLED_LANGUAGES = ["en", "de"] as const;

export type Lang = (typeof ENABLED_LANGUAGES)[number];

/** The language every fallback (invalid segment, root page chrome) renders in. */
export const DEFAULT_LANG = ENABLED_LANGUAGES[0];

/** Display name of each enabled language, in that language (chooser, task 4.1). */
export const LANGUAGE_NAMES: Record<Lang, string> = {
	en: "English",
	de: "Deutsch",
};

/** Narrows a raw dynamic-segment value to an enabled {@link Lang}. */
export function isLang(value: string): value is Lang {
	return (ENABLED_LANGUAGES as readonly string[]).includes(value);
}
