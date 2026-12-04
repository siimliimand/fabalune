/**
 * Sitemap assembly (add-seo-base task 3.1, design decision 4) — the pure
 * half of the per-language sitemap route: entries from the query layer's
 * indexable-page set, then the XML serialization. Unit tests pin the entry
 * shape and the XML (escaping included); the route handler only validates
 * the language, reads the origin and queries the database.
 *
 * The published-only / market-restriction / beta-exclusion visibility rules
 * are the query layer's job (listIndexablePages) — this module trusts its
 * result, exactly like the pages trust the listing wrappers.
 */

import { DEFAULT_LANG, isLang, type Lang } from "../languages";
import { pagePath } from "../pages";
import { coverAssetUrl } from "../player/artwork";
import { sectionPath } from "../sections";
import { siteUrl } from "./site-url";

/**
 * The story-page path of a version: the version language's stories-section
 * word plus the slug — or null when the language is not enabled (its pages
 * 404, so it must not be listed or advertised). The resolver is injectable
 * so unit tests can exercise multi-language clusters without configuring
 * their section words.
 */
export type StoryPathResolver = (lang: string, slug: string) => string | null;

function defaultStoryPath(lang: string, slug: string): string | null {
	if (!isLang(lang)) {
		return null;
	}
	return `${sectionPath(lang, "stories")}/${slug}`;
}

/** One sitemap `<url>` entry before serialization. */
export type SitemapEntry = {
	/** Absolute address (the `<loc>`). */
	url: string;
	/** The optional `<lastmod>`; ISO instant or Date. */
	lastModified?: Date | string;
	/**
	 * hreflang alternates of the page (`xhtml:link` entries). Emitted only
	 * for pages with more than one language version — a lone language's
	 * self-link is noise.
	 */
	alternates?: Record<string, string>;
	/**
	 * Absolute image addresses listed under the page (`image:image` entries,
	 * add-story-covers 5.4) — the page's resolved cover, when it has one.
	 */
	images?: string[];
};

/** Structural shapes of the query layer's IndexablePages result. */
export type IndexableStory = {
	slug: string;
	type: string;
	updatedAt: number;
	chapterNumbers: number[];
	/** Published cover versions (add-story-covers); absent = no covers. */
	coverVersion?: number | null;
	chapterCoverVersions?: Record<number, number>;
	versions: Array<{ lang: string; slug: string }>;
};
export type IndexableHub = { slug: string; createdAt: number };

/** The serialized sitemap XML for the entries (W3C dates, escaped text). */
export function sitemapXml(entries: readonly SitemapEntry[]): string {
	const urls = entries
		.map((entry) => {
			const parts = [`\t<url>`, `\t\t<loc>${escapeXml(entry.url)}</loc>`];
			if (entry.alternates) {
				for (const [lang, href] of Object.entries(entry.alternates)) {
					parts.push(
						`\t\t<xhtml:link rel="alternate" hreflang="${escapeXml(lang)}" href="${escapeXml(href)}"/>`,
					);
				}
			}
			if (entry.lastModified !== undefined) {
				parts.push(`\t\t<lastmod>${toW3cDate(entry.lastModified)}</lastmod>`);
			}
			for (const image of entry.images ?? []) {
				parts.push(
					`\t\t<image:image>`,
					`\t\t\t<image:loc>${escapeXml(image)}</image:loc>`,
					`\t\t</image:image>`,
				);
			}
			parts.push("\t</url>");
			return parts.join("\n");
		})
		.join("\n");
	return [
		`<?xml version="1.0" encoding="UTF-8"?>`,
		`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">`,
		urls,
		`</urlset>`,
		"",
	].join("\n");
}

/**
 * The sitemap index: one `<sitemap>` per enabled language's sitemap, for
 * Search Console and Bing (seo-discovery "Sitemap discovery"). The
 * per-language sitemaps stay the units of content.
 */
export function sitemapIndexXml(origin: string, languages: readonly string[]): string {
	const items = languages
		.map(
			(lang) =>
				`\t<sitemap>\n\t\t<loc>${escapeXml(siteUrl(origin, `/${lang}/sitemap.xml`))}</loc>\n\t</sitemap>`,
		)
		.join("\n");
	return [
		`<?xml version="1.0" encoding="UTF-8"?>`,
		`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
		items,
		`</sitemapindex>`,
		"",
	].join("\n");
}

/**
 * Every indexable page of one language, in sitemap order: the language
 * home, the catalog, the collection hubs, the story and episode pages, and
 * the static About / editorial-policy / legal pages (terms, privacy,
 * refund, imprint). Story `lastmod` is the master
 * row's update time; hubs use their creation time; the timestamp-less
 * static pages omit `lastmod` (optional in the protocol). Stories with
 * published siblings carry their alternates cluster.
 */
export function languageSitemapEntries(
	origin: string,
	lang: string,
	pages: {
		stories: readonly IndexableStory[];
		hubs: readonly IndexableHub[];
		/** Root-relative addresses of the length/age hubs worth indexing (3+ stories). */
		browse?: readonly string[];
	},
	storyPath: StoryPathResolver = defaultStoryPath,
	/** The public audio base URL cover files live under; null lists no images. */
	coverBase: string | null = null,
): SitemapEntry[] {
	// The caller validates the language (the route's isLang guard); the
	// section-word tables are keyed by the enabled languages exactly.
	const storiesBase = sectionPath(lang as Lang, "stories");
	const collectionsBase = sectionPath(lang as Lang, "collections");

	// The listing pages change when their newest content does: lastmod is the
	// latest story or hub date (absent when the language has no content yet).
	const newest = Math.max(
		...pages.stories.map((story) => story.updatedAt),
		...pages.hubs.map((hub) => hub.createdAt),
	);
	const listingLastModified = Number.isFinite(newest) ? new Date(newest) : undefined;
	const entries: SitemapEntry[] = [
		{ url: siteUrl(origin, `/${lang}`), lastModified: listingLastModified },
		{ url: siteUrl(origin, storiesBase), lastModified: listingLastModified },
	];

	for (const hub of pages.hubs) {
		entries.push({
			url: siteUrl(origin, `${collectionsBase}/${hub.slug}`),
			lastModified: new Date(hub.createdAt),
		});
	}

	for (const path of pages.browse ?? []) {
		entries.push({ url: siteUrl(origin, path), lastModified: listingLastModified });
	}

	for (const story of pages.stories) {
		// The story's own path must resolve (its language is the sitemap's —
		// always enabled after the route's validation) — skip otherwise.
		const ownPath = storyPath(lang, story.slug);
		if (!ownPath) {
			continue;
		}
		// Alternates only from servable versions; disabled languages never
		// enter the cluster (their addresses do not exist).
		const versionPaths = story.versions
			.map((version) => ({ lang: version.lang, path: storyPath(version.lang, version.slug) }))
			.filter((version): version is { lang: string; path: string } => version.path !== null);
		let alternates: Record<string, string> | undefined;
		if (versionPaths.length > 1) {
			alternates = Object.fromEntries(
				versionPaths.map((version) => [version.lang, siteUrl(origin, version.path)]),
			);
			// x-default points at the English page (site plan §7.2), matching
			// the page-level hreflang.
			const english = versionPaths.find((version) => version.lang === DEFAULT_LANG);
			if (english) {
				alternates["x-default"] = siteUrl(origin, english.path);
			}
		}
		const storyImage = coverImage(coverBase, lang, story.slug, story.coverVersion, null);
		entries.push({
			url: siteUrl(origin, ownPath),
			lastModified: new Date(story.updatedAt),
			alternates,
			images: storyImage ? [storyImage] : undefined,
		});
		// Episode addresses exist for books only (a tale's /1 address 404s).
		if (story.type === "book") {
			for (const number of story.chapterNumbers) {
				// Episode cover → book cover fallback (same chain as the page).
				const episodeImage =
					coverImage(coverBase, lang, story.slug, story.chapterCoverVersions?.[number], number) ??
					storyImage;
				entries.push({
					url: siteUrl(origin, `${ownPath}/${number}`),
					lastModified: new Date(story.updatedAt),
					images: episodeImage ? [episodeImage] : undefined,
				});
			}
		}
	}

	entries.push(
		{ url: siteUrl(origin, pagePath(lang, "about")) },
		{ url: siteUrl(origin, pagePath(lang, "editorial-policy")) },
	);
	// The pricing page (add-pricing-page) and the legal pages (add-legal-pages)
	// are indexable public static pages,
	// timestamp-less like the other static entries.
	for (const page of ["pricing", "terms", "privacy", "refund", "imprint"] as const) {
		entries.push({ url: siteUrl(origin, pagePath(lang, page)) });
	}
	return entries;
}

/** The 1200 WebP address of a published cover, or null (no cover / no base). */
function coverImage(
	coverBase: string | null,
	lang: string,
	slug: string,
	version: number | null | undefined,
	episode: number | null,
): string | null {
	return coverAssetUrl(coverBase, lang, slug, "1200", { version, episode });
}

/** Dates serialize as W3C instants (the sitemap protocol's date form). */
function toW3cDate(value: Date | string): string {
	const date = typeof value === "string" ? new Date(value) : value;
	return date.toISOString();
}

/** XML text escaping for loc/href values (& first, then the delimiters). */
function escapeXml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}
