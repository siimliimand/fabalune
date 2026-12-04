/**
 * The literal public pages and their per-language address segments
 * (fix-site-review-findings task 1.3, plan decision E).
 *
 * The page FILES keep their English folder names (`about/`, `imprint/` …);
 * a German address is served through a rewrite in next.config.ts
 * (`/de/impressum` → `/de/imprint`), and the English-named German address
 * redirects permanently to the German one. Everything that builds a link,
 * canonical, hreflang entry or sitemap entry goes through `pagePath`, so the
 * address a page advertises is the address it is served at.
 *
 * Deliberately free of runtime imports: next.config.ts imports this file.
 */

export const STATIC_PAGES = [
	"about",
	"editorial-policy",
	"terms",
	"privacy",
	"refund",
	"imprint",
	"pricing",
] as const;
export type StaticPage = (typeof STATIC_PAGES)[number];

/** The address segment of each page per language (English = the folder name). */
export const PAGE_SEGMENTS: Record<string, Record<StaticPage, string>> = {
	en: {
		about: "about",
		"editorial-policy": "editorial-policy",
		terms: "terms",
		privacy: "privacy",
		refund: "refund",
		imprint: "imprint",
		pricing: "pricing",
	},
	de: {
		about: "ueber-uns",
		"editorial-policy": "redaktionelle-grundsaetze",
		terms: "agb",
		privacy: "datenschutz",
		refund: "rueckerstattung",
		imprint: "impressum",
		pricing: "preise",
	},
};

/** The root-relative address of a page in a language, e.g. "/de/impressum". */
export function pagePath(lang: string, page: StaticPage): string {
	const segments = PAGE_SEGMENTS[lang];
	if (!segments) {
		throw new Error(`no page segments configured for language "${lang}"`);
	}
	return `/${lang}/${segments[page]}`;
}

/** One entry per language: the page's address there (hreflang / switcher). */
export function pageLanguagePaths(
	page: StaticPage,
	languages: readonly string[],
): Array<{ lang: string; path: string }> {
	return languages.map((lang) => ({ lang, path: pagePath(lang, page) }));
}

/**
 * next.config.ts routing: for every language whose segment differs from the
 * folder name, a rewrite (localized address → folder) and a permanent
 * redirect (the folder-named address → localized address).
 */
export function pageRouting(): {
	rewrites: Array<{ source: string; destination: string }>;
	redirects: Array<{ source: string; destination: string; permanent: true }>;
} {
	const rewrites: Array<{ source: string; destination: string }> = [];
	const redirects: Array<{ source: string; destination: string; permanent: true }> = [];
	for (const [lang, segments] of Object.entries(PAGE_SEGMENTS)) {
		for (const page of STATIC_PAGES) {
			const segment = segments[page];
			if (segment === page) {
				continue;
			}
			rewrites.push({ source: `/${lang}/${segment}`, destination: `/${lang}/${page}` });
			redirects.push({
				source: `/${lang}/${page}`,
				destination: `/${lang}/${segment}`,
				permanent: true,
			});
		}
	}
	return { rewrites, redirects };
}

/** The localized segments, for the `[section]` reserved list. */
export function allPageSegments(): string[] {
	return Object.values(PAGE_SEGMENTS).flatMap((segments) => Object.values(segments));
}
