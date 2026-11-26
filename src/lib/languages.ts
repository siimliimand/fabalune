/**
 * Single source of truth for the enabled site languages.
 *
 * Localization is rolled out market by market (docs/ — language priority
 * research), and a language version is indexed only after a native reviewer
 * signs off (AGENTS.md editorial rules): unreviewed languages are never
 * enabled here. For the platform-foundation spike that means English only.
 */
export const ENABLED_LANGUAGES = ["en"] as const;

export type Lang = (typeof ENABLED_LANGUAGES)[number];

/** Narrows a raw dynamic-segment value to an enabled {@link Lang}. */
export function isLang(value: string): value is Lang {
	return (ENABLED_LANGUAGES as readonly string[]).includes(value);
}
