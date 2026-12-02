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
 *   itself, so published pages and the beta page agree.
 */

import { DEFAULT_LANG, ENABLED_LANGUAGES, isLang, LANGUAGE_NAMES, type Lang } from "../languages";
import { siteUrl } from "./site-url";

/** One language version of a page: the language and its root-relative path. */
export type LanguagePath = { lang: string; path: string };

/** The alternates fragment pages merge into their Metadata. */
export type PageAlternates = {
	canonical: string;
	languages: Record<string, string>;
	/** Feed autodiscovery: media type → absolute address (seo-discovery "Feed autodiscovery"). */
	types?: Record<string, string>;
};

/**
 * Builds the alternates: `canonical` from the page's own path, `languages`
 * from the given per-language paths, `x-default` → the default-language
 * entry. The page itself is in the map only when `languagePaths` lists it
 * (hreflang self for published pages); a beta page is omitted, like in its
 * siblings' clusters.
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
	// No implicit self entry: a page appears in its own cluster only when
	// the caller lists it. A beta page (noindex) is not in its published
	// siblings' clusters, so it must not advertise itself either — the
	// relation stays reciprocal (fix-site-review-findings task 3.7). The root
	// chooser carries the per-language homes and x-default the same way.

	const defaultPath = languagePaths.find((entry) => entry.lang === DEFAULT_LANG);
	if (defaultPath) {
		languages["x-default"] = siteUrl(origin, defaultPath.path);
	}

	return { canonical: siteUrl(origin, pagePath), languages };
}

/**
 * The language versions of a page whose address is the SAME in every
 * language apart from the leading segment (home, About, editorial policy,
 * the legal pages): the path with the language segment swapped, one per
 * enabled language. NOT for localized section words (the catalog at
 * /de/geschichten is /en/stories) — those pass `sectionLanguagePaths` —
 * nor for story/hub pages, whose per-language slugs differ.
 */
export function staticLanguagePaths(pagePath: string, enabled: readonly string[]): LanguagePath[] {
	return enabled.map((lang) => ({ lang, path: withLangSegment(pagePath, lang) }));
}

/** Swaps a path's language segment for `lang`, preserving the rest. */
function withLangSegment(pagePath: string, lang: string): string {
	const parts = pagePath.split("/");
	parts[1] = lang;
	return parts.join("/");
}

/** One link to another language version: its code, own-language name, address. */
export type OtherLanguageLink = { lang: Lang; name: string; href: string };

/**
 * The other-language links of a page (add-language-switcher decision 4):
 * the given versions minus the current language and minus any language that
 * is not enabled, ordered as ENABLED_LANGUAGES, each named in its own
 * language. Shared by the header control and the story pages' "Also in".
 */
export function otherLanguageLinks(
	current: string,
	versions: readonly LanguagePath[],
): OtherLanguageLink[] {
	const links: OtherLanguageLink[] = [];
	for (const lang of ENABLED_LANGUAGES) {
		if (lang === current) {
			continue;
		}
		const version = versions.find((entry) => entry.lang === lang && isLang(entry.lang));
		if (version) {
			links.push({ lang, name: LANGUAGE_NAMES[lang], href: version.path });
		}
	}
	return links;
}
