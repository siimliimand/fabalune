/**
 * Canonical + hreflang alternates assembly (add-seo-base task 1.5, design
 * decision 2) — the pure half of every public page's metadata. The builder
 * composes Next's `alternates` shape from the page's own path and the paths
 * of its language versions; pages merge the result into `generateMetadata`.
 *
 * - Canonical is always the page's plain localized address (no query
 *   parameters — seo-discovery "Alternate address").
 * - `languages` carries one absolute URL per known language version, SELF
 *   included (hreflang self), plus `x-default` pointing at the English page
 *   (site plan §7.2). With English the only enabled language the map is
 *   self + x-default; C17 completes the clusters on exactly this mechanism.
 * - A beta current version is absent from its own cluster (its siblings come
 *   from the published-only query layer) — a noindex page never advertises
 *   itself as an alternate of another language.
 */

import { DEFAULT_LANG } from "../languages";
import { siteUrl } from "./site-url";

/** One language version of a page: the language and its root-relative path. */
export type LanguagePath = { lang: string; path: string };

/** The alternates fragment pages merge into their Metadata. */
export type PageAlternates = {
	canonical: string;
	languages: Record<string, string>;
};

/**
 * Builds the alternates: `canonical` from the page's own path, `languages`
 * from the given per-language paths, `x-default` → the default-language
 * entry. The page's own path is ALWAYS in the map (hreflang self) even when
 * `languagePaths` omits it (the beta-page case).
 */
export function buildAlternates(
	origin: string,
	pagePath: string,
	languagePaths: readonly LanguagePath[],
): PageAlternates {
	const languages: Record<string, string> = {};
	for (const { lang, path } of languagePaths) {
		languages[lang] = siteUrl(origin, path);
	}
	languages[currentLang(pagePath)] = siteUrl(origin, pagePath);

	const defaultPath = languagePaths.find((entry) => entry.lang === DEFAULT_LANG);
	if (defaultPath) {
		languages["x-default"] = siteUrl(origin, defaultPath.path);
	}

	return { canonical: siteUrl(origin, pagePath), languages };
}

/**
 * The language versions of a SECTION-LESS page (home, catalog, About,
 * editorial policy): the same path with the leading language segment
 * swapped, one per enabled language. Story pages pass their siblings
 * instead — per-language slugs differ, so their paths are not derivable.
 */
export function staticLanguagePaths(pagePath: string, enabled: readonly string[]): LanguagePath[] {
	return enabled.map((lang) => ({ lang, path: withLangSegment(pagePath, lang) }));
}

/** The leading language segment of a root-relative path, e.g. "en". */
function currentLang(pagePath: string): string {
	return pagePath.split("/")[1] ?? DEFAULT_LANG;
}

/** Swaps a path's language segment for `lang`, preserving the rest. */
function withLangSegment(pagePath: string, lang: string): string {
	const parts = pagePath.split("/");
	parts[1] = lang;
	return parts.join("/");
}
