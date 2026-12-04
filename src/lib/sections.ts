/**
 * The localized `[section]` route segment (design decision 1, plan decision E).
 *
 * Public story addresses are `/[lang]/[section]/…`, where `section` is a word
 * configured per language (English: `stories`, `collections`, `browse`; German:
 * `geschichten`, `sammlungen`, `entdecken`). The segment is a dynamic route
 * parameter, so every value must be validated against the language's words —
 * an unknown word means the page does not exist (localization spec "Localized
 * section segment").
 *
 * Literal pages (`/about`, `/editorial-policy`, the legal pages `/terms`,
 * `/privacy`, `/refund`, `/imprint`) sit beside the dynamic
 * `[section]` folder; Next.js resolves static segments first, and the
 * validator below rejects their names even if a future section word collided
 * with one — adding a literal top-level page therefore only requires
 * appending its name to RESERVED_PAGE_SEGMENTS (design decision 1).
 */

import type { Lang } from "./languages";
import { allPageSegments } from "./pages";

export type Section = "stories" | "collections" | "browse";

/** The section words per enabled language, in display order. */
const SECTION_WORDS: Record<Lang, readonly [Section, string][]> = {
	en: [
		["stories", "stories"],
		["collections", "collections"],
		["browse", "browse"],
	],
	de: [
		["stories", "geschichten"],
		["collections", "sammlungen"],
		["browse", "entdecken"],
	],
};

/** Literal page segments that `[section]` must never swallow. */
export const RESERVED_PAGE_SEGMENTS = [
	"about",
	"editorial-policy",
	"terms",
	"privacy",
	"refund",
	"imprint",
	"pricing",
] as const;

/**
 * The validated section for a raw `[section]` value, or null when the value
 * is not the language's word for a section or names a literal page. The
 * caller turns null into `notFound()`.
 */
export function resolveSection(lang: Lang, value: string): Section | null {
	if (
		(RESERVED_PAGE_SEGMENTS as readonly string[]).includes(value) ||
		allPageSegments().includes(value)
	) {
		return null;
	}
	const match = SECTION_WORDS[lang].find(([, candidate]) => candidate === value);
	return match?.[0] ?? null;
}

/** The address prefix of a section in a language, e.g. "/en/stories". */
export function sectionPath(lang: Lang, section: Section): string {
	const match = SECTION_WORDS[lang].find(([name]) => name === section);
	if (!match) {
		throw new Error(`section "${section}" is not configured for language "${lang}"`);
	}
	return `/${lang}/${match[1]}`;
}
