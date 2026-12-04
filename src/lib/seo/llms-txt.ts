/**
 * The `/llms.txt` site guide (seo-discovery "Site guide for AI assistants",
 * fix-site-review-findings task 3.4): a plain-text map for assistants that
 * read the site on a user's behalf — what Fabaluna is, how its content is
 * made, and where each language's catalog, editorial pages, feed and
 * sitemap live. Pure over (origin, languages) so a test pins the shape; the
 * route file only serves it.
 */

import { LANGUAGE_NAMES, type Lang } from "../languages";
import { pagePath } from "../pages";
import { sectionPath } from "../sections";
import { siteUrl } from "./site-url";

export function llmsTxt(input: { origin: string; languages: readonly Lang[] }): string {
	const { origin, languages } = input;
	const lines: string[] = [
		"# Fabaluna",
		"",
		"> Classic public-domain stories and chapter books for children, retold in fresh language, edited by a named human and narrated aloud by AI voices. Built for bedtime: every story states how long it takes to listen and which ages it suits.",
		"",
		"How the content is made:",
		"- Every story is a classic whose original text is in the public domain; each page names the source. The retelling is new text, not a copy of any edition.",
		'- Every story page carries an "About this tale" note by a named human editor.',
		"- All audio is narrated by AI voices and is labelled as such on every page.",
		"- A non-English version is indexed only after a native-language reviewer has signed off; unreviewed versions are marked beta and kept out of search.",
		"- Tales are free to read and listen to. Some chapters of longer books need a subscription; their text stays free to read.",
		"",
	];
	for (const lang of languages) {
		lines.push(
			`## ${LANGUAGE_NAMES[lang]} (${lang})`,
			"",
			`- [Home — tonight's story](${siteUrl(origin, `/${lang}`)})`,
			`- [All stories](${siteUrl(origin, sectionPath(lang, "stories"))}): every published tale and book, with length and age range`,
			`- [Collections](${siteUrl(origin, sectionPath(lang, "collections"))}): stories grouped by author or series`,
			`- [About](${siteUrl(origin, pagePath(lang, "about"))})`,
			`- [Pricing](${siteUrl(origin, pagePath(lang, "pricing"))}): plans, what is free and what a subscription adds`,
			`- [Editorial policy](${siteUrl(origin, pagePath(lang, "editorial-policy"))}): how stories are selected, retold, reviewed and narrated`,
			`- [Podcast feed](${siteUrl(origin, `/${lang}/podcast.xml`)}): the free tales as a podcast`,
			`- [Sitemap](${siteUrl(origin, `/${lang}/sitemap.xml`)})`,
			"",
		);
	}
	lines.push("## Optional", "");
	for (const lang of languages) {
		lines.push(
			`- [${LANGUAGE_NAMES[lang]}: terms](${siteUrl(origin, pagePath(lang, "terms"))}), [privacy](${siteUrl(origin, pagePath(lang, "privacy"))}), [imprint](${siteUrl(origin, pagePath(lang, "imprint"))})`,
		);
	}
	lines.push("");
	return lines.join("\n");
}
