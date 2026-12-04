import { describe, expect, it } from "vitest";
import {
	languageSitemapEntries,
	type SitemapEntry,
	sitemapIndexXml,
	sitemapXml,
} from "../../src/lib/seo/sitemap-xml";

const TS = Date.parse("2026-11-01T00:00:00Z");

/** A test resolver standing in for the section-word configuration. */
const syntheticStoryPath = (lang: string, slug: string): string | null =>
	`/${lang}/stories/${slug}`;

const PAGES = {
	stories: [
		{
			slug: "seed-the-wizard",
			type: "book",
			updatedAt: TS,
			chapterNumbers: [1, 2],
			versions: [
				{ lang: "de", slug: "der-zauberer" },
				{ lang: "en", slug: "seed-the-wizard" },
			],
		},
		{
			slug: "seed-pigs",
			type: "tale",
			updatedAt: TS,
			chapterNumbers: [1],
			versions: [{ lang: "en", slug: "seed-pigs" }],
		},
	],
	hubs: [{ slug: "seed-grimm", createdAt: TS }],
};

describe("languageSitemapEntries", () => {
	const entries = languageSitemapEntries("https://fabaluna.com", "en", PAGES, syntheticStoryPath);

	it("opens with the home and catalog of the language", () => {
		expect(entries[0]?.url).toBe("https://fabaluna.com/en");
		expect(entries[1]?.url).toBe("https://fabaluna.com/en/stories");
		// The listing pages carry the newest content date (fix-site-review-findings 3.6).
		expect(entries[0]?.lastModified).toBeInstanceOf(Date);
		expect(entries[1]?.lastModified).toEqual(entries[0]?.lastModified);
	});

	it("leaves the listing pages without lastmod when the language has no content", () => {
		const empty = languageSitemapEntries("https://fabaluna.com", "en", { stories: [], hubs: [] });
		expect(empty[0]?.lastModified).toBeUndefined();
	});

	it("lists hubs with lastmod", () => {
		const hub = entries.find((entry) => entry.url.endsWith("/collections/seed-grimm"));
		expect(hub?.lastModified).toEqual(new Date(TS));
	});

	it("lists story pages with lastmod, no episode addresses for tales", () => {
		const pigs = entries.find((entry) => entry.url.endsWith("/stories/seed-pigs"));
		expect(pigs?.lastModified).toEqual(new Date(TS));
		expect(entries.some((entry) => entry.url.endsWith("/stories/seed-pigs/1"))).toBe(false);
	});

	it("lists episode addresses for books only", () => {
		expect(entries.some((entry) => entry.url.endsWith("/stories/seed-the-wizard/1"))).toBe(true);
		expect(entries.some((entry) => entry.url.endsWith("/stories/seed-the-wizard/2"))).toBe(true);
	});

	it("carries the alternates cluster for multi-version stories, x-default → English", () => {
		const wizard = entries.find((entry) => entry.url.endsWith("/stories/seed-the-wizard"));
		expect(wizard?.alternates).toEqual({
			de: "https://fabaluna.com/de/stories/der-zauberer",
			en: "https://fabaluna.com/en/stories/seed-the-wizard",
			"x-default": "https://fabaluna.com/en/stories/seed-the-wizard",
		});
	});

	it("omits alternates for single-version stories", () => {
		const pigs = entries.find((entry) => entry.url.endsWith("/stories/seed-pigs"));
		expect(pigs?.alternates).toBeUndefined();
	});

	it("carries every static page, timestamp-less, position-independent", () => {
		// Asserted by URL (not array position) so appending pages cannot
		// silently break the pin (add-legal-pages task 3.1).
		const staticPaths = [
			"/en/about",
			"/en/editorial-policy",
			"/en/pricing",
			"/en/terms",
			"/en/privacy",
			"/en/refund",
			"/en/imprint",
		];
		for (const path of staticPaths) {
			const entry = entries.find((candidate) => candidate.url === `https://fabaluna.com${path}`);
			expect(entry, `missing static page ${path}`).toBeDefined();
			expect(entry?.lastModified).toBeUndefined();
		}
	});
});

describe("sitemapXml", () => {
	it("serializes the urlset with lastmod and xhtml alternates", () => {
		const entries: SitemapEntry[] = [
			{ url: "https://fabaluna.com/en" },
			{
				url: "https://fabaluna.com/en/stories/seed-the-wizard",
				lastModified: new Date(TS),
				alternates: {
					en: "https://fabaluna.com/en/stories/seed-the-wizard",
					"x-default": "https://fabaluna.com/en/stories/seed-the-wizard",
				},
			},
		];
		const xml = sitemapXml(entries);
		expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
		expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
		expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
		expect(xml).toContain("<loc>https://fabaluna.com/en</loc>");
		expect(xml).toContain("<lastmod>2026-11-01T00:00:00.000Z</lastmod>");
		expect(xml).toContain(
			'<xhtml:link rel="alternate" hreflang="x-default" href="https://fabaluna.com/en/stories/seed-the-wizard"/>',
		);
	});

	it("escapes XML-delimiting characters in the locs", () => {
		const xml = sitemapXml([{ url: "https://fabaluna.com/a?x=1&y=<2>" }]);
		expect(xml).toContain("<loc>https://fabaluna.com/a?x=1&amp;y=&lt;2&gt;</loc>");
	});
});

describe("sitemap images (add-story-covers 5.4)", () => {
	const BASE = "https://pub-x.r2.dev";
	const pages: Parameters<typeof languageSitemapEntries>[2] = {
		stories: [
			{
				slug: "seed-the-wizard",
				type: "book",
				updatedAt: TS,
				chapterNumbers: [1, 2, 3],
				coverVersion: 2,
				chapterCoverVersions: { 1: 5 },
				versions: [{ lang: "en", slug: "seed-the-wizard" }],
			},
			{
				slug: "seed-pigs",
				type: "tale",
				updatedAt: TS,
				chapterNumbers: [1],
				coverVersion: null,
				chapterCoverVersions: {},
				versions: [{ lang: "en", slug: "seed-pigs" }],
			},
			{
				slug: "seed-cat",
				type: "tale",
				updatedAt: TS,
				chapterNumbers: [1],
				versions: [{ lang: "en", slug: "seed-cat" }],
			},
		],
		hubs: [],
	};
	const entries = languageSitemapEntries(
		"https://fabaluna.com",
		"en",
		pages,
		syntheticStoryPath,
		BASE,
	);
	const byUrl = (suffix: string) => entries.find((entry) => entry.url.endsWith(suffix));

	it("lists the 1200 WebP under a story with a cover", () => {
		expect(byUrl("/stories/seed-the-wizard")?.images).toEqual([
			`${BASE}/covers/en/seed-the-wizard-1200.webp?v=2`,
		]);
	});

	it("lists an episode's own cover, else the book cover", () => {
		expect(byUrl("/stories/seed-the-wizard/1")?.images).toEqual([
			`${BASE}/covers/en/seed-the-wizard-e01-1200.webp?v=5`,
		]);
		expect(byUrl("/stories/seed-the-wizard/2")?.images).toEqual([
			`${BASE}/covers/en/seed-the-wizard-1200.webp?v=2`,
		]);
	});

	it("emits no image entry without a cover or without a base", () => {
		expect(byUrl("/stories/seed-pigs")?.images).toBeUndefined();
		expect(byUrl("/stories/seed-cat")?.images).toBeUndefined();
		const noBase = languageSitemapEntries("https://fabaluna.com", "en", pages, syntheticStoryPath);
		expect(noBase.every((entry) => entry.images === undefined)).toBe(true);
	});

	it("serializes the image namespace and absolute, escaped image:loc entries", () => {
		const xml = sitemapXml(entries);
		expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
		expect(xml).toContain(
			`<image:image>\n\t\t\t<image:loc>${BASE}/covers/en/seed-the-wizard-1200.webp?v=2</image:loc>\n\t\t</image:image>`,
		);
		const escaped = sitemapXml([
			{ url: "https://fabaluna.com/a", images: ["https://x/y?a=1&v=2"] },
		]);
		expect(escaped).toContain("<image:loc>https://x/y?a=1&amp;v=2</image:loc>");
		expect(sitemapXml([{ url: "https://fabaluna.com/a" }])).not.toContain("<image:image>");
	});
});

describe("sitemapIndexXml", () => {
	it("lists one sitemap per enabled language", () => {
		const xml = sitemapIndexXml("https://fabaluna.com", ["en", "de"]);
		expect(xml).toContain("<sitemapindex");
		expect(xml).toContain("<loc>https://fabaluna.com/en/sitemap.xml</loc>");
		expect(xml).toContain("<loc>https://fabaluna.com/de/sitemap.xml</loc>");
	});
});
