/**
 * The social/canonical metadata fragment shared by every public page
 * (add-seo-base task 2.1, design decisions 2 and 6). Pages read the site
 * origin (async, `getSiteUrl`) and their own title/description, then merge
 * this fragment into their Metadata:
 *
 *   return { title, description, ...socialMetadata({ origin, path, ... }) };
 *
 * The fragment carries the canonical + hreflang alternates (buildAlternates,
 * self + x-default → English) and the Open Graph / Twitter card with an
 * ABSOLUTE preview image — the story's pipeline cover when one exists, the
 * committed default card otherwise (the "No cover produced yet" scenario).
 * Absolute addresses mean `metadataBase` is not load-bearing; the root
 * layout still sets it (from the same origin) as the framework's fallback.
 */

import type { Metadata } from "next";

import { ENABLED_LANGUAGES, type Lang } from "../languages";
import { type Section, sectionPath } from "../sections";
import { buildAlternates, type LanguagePath, staticLanguagePaths } from "./alternates";
import { siteUrl } from "./site-url";

/** The committed default card (1200×630, language-neutral; task 2.4). */
export const DEFAULT_OG_PATH = "/og-default.png";
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
export const OG_IMAGE_ALT = "Fabaluna — classic stories for children, told aloud";

/** The og:locale of each enabled language (Open Graph uses underscores). */
export const OGRAPH_LOCALES: Record<Lang, string> = {
	en: "en_US",
	de: "de_DE",
};

export type SocialMetadataInput = {
	/** The site origin (from getSiteUrl). */
	origin: string;
	/** The page's root-relative canonical path, e.g. "/en/stories/pigs". */
	path: string;
	title: string;
	description: string;
	/** The page's language (og:locale). */
	lang: Lang;
	/**
	 * The page's language versions when they are NOT the static per-language
	 * swap of the path — story pages pass their published siblings here
	 * (per-language slugs differ). The current page is always kept in the
	 * map (hreflang self), so a beta page never advertises itself.
	 */
	versions?: readonly LanguagePath[];
	/**
	 * The absolute preview image for this page; defaults to the site's
	 * committed default card.
	 */
	imageUrl?: string | null;
};

/** The alternates + openGraph + twitter fragment of a public page. */
export function socialMetadata(
	input: SocialMetadataInput,
): Pick<Metadata, "alternates" | "openGraph" | "twitter"> {
	const versions = input.versions ?? staticLanguagePaths(input.path, ENABLED_LANGUAGES);
	const alternates = buildAlternates(input.origin, input.path, versions);
	// Every page of a language announces that language's podcast feed
	// (rel="alternate" type="application/rss+xml") so feed readers and
	// crawlers can find it from wherever they land.
	alternates.types = {
		"application/rss+xml": siteUrl(input.origin, `/${input.lang}/podcast.xml`),
	};
	const image = input.imageUrl ?? siteUrl(input.origin, DEFAULT_OG_PATH);

	return {
		alternates,
		openGraph: {
			type: "website",
			// og:url mirrors the canonical address.
			url: alternates.canonical,
			siteName: "Fabaluna",
			title: input.title,
			description: input.description,
			locale: OGRAPH_LOCALES[input.lang],
			images: [
				{
					url: image,
					width: OG_IMAGE_WIDTH,
					height: OG_IMAGE_HEIGHT,
					alt: OG_IMAGE_ALT,
				},
			],
		},
		twitter: {
			card: "summary_large_image",
			title: input.title,
			description: input.description,
			images: [image],
		},
	};
}

/**
 * The published sibling versions of a story page, narrowed to the enabled
 * languages (a published version of a DISABLED language has no pages — its
 * address 404s — so it never enters the hreflang cluster) and mapped to
 * their per-language paths. The current page's own path is always kept by
 * buildAlternates, so a beta page never advertises itself.
 */
export function storyVersionPaths(
	siblings: ReadonlyArray<{ lang: string; slug: string }>,
	storiesBase: (lang: Lang) => string,
): LanguagePath[] {
	return siblings
		.filter((sibling) => (ENABLED_LANGUAGES as readonly string[]).includes(sibling.lang))
		.map((sibling) => ({
			lang: sibling.lang,
			path: `${storiesBase(sibling.lang as Lang)}/${sibling.slug}`,
		}));
}

/**
 * The language versions of a section page (the catalog): each enabled
 * language's OWN section word — /en/stories ↔ /de/geschichten — never the
 * current word under another language prefix (which 404s).
 */
export function sectionLanguagePaths(section: Section): LanguagePath[] {
	return ENABLED_LANGUAGES.map((lang) => ({ lang, path: sectionPath(lang, section) }));
}

/** True when `lang` is an enabled language (narrowing helper). */
function isEnabled(lang: string): lang is Lang {
	return (ENABLED_LANGUAGES as readonly string[]).includes(lang);
}

/**
 * The language versions of a collection hub: its per-language slugs under
 * each language's collections word, enabled languages only. The caller
 * passes only the versions that are indexable (hub with a listed member).
 */
export function collectionVersionPaths(
	versions: ReadonlyArray<{ lang: string; slug: string }>,
): LanguagePath[] {
	return versions.flatMap((version) =>
		isEnabled(version.lang)
			? [
					{
						lang: version.lang,
						path: `${sectionPath(version.lang, "collections")}/${version.slug}`,
					},
				]
			: [],
	);
}

/**
 * The language versions of a book EPISODE page: each published sibling's
 * same-numbered episode, only where that sibling has that chapter (a
 * sibling without it would advertise a 404). x-default then follows the
 * shared rule — the English entry when present.
 */
export function episodeVersionPaths(
	siblings: ReadonlyArray<{ lang: string; slug: string }>,
	siblingChapters: Readonly<Record<string, readonly number[]>>,
	episode: number,
): LanguagePath[] {
	return storyVersionPaths(
		siblings.filter((sibling) => siblingChapters[sibling.lang]?.includes(episode) ?? false),
		(lang) => sectionPath(lang, "stories"),
	).map((version) => ({ ...version, path: `${version.path}/${episode}` }));
}
