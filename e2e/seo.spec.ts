/**
 * The SEO surface of add-seo-base (task 4.3), against the seeded local
 * database (scripts/seed.ts --local; the web server is the OpenNext preview
 * Worker on :8787). The SAME base URL value feeds canonical/og:url/sitemap
 * locs via SITE_URL in .dev.vars — so every absolute address asserted here
 * is `http://localhost:8787…`.
 *
 * Contract under test (seo-discovery + the two ADDED requirements):
 * - canonical + hreflang (self, x-default) on story/episode/static pages;
 * - JSON-LD: Audiobook with the AI-narration disclosure in readBy, author
 *   from stories.original_author (Oz: L. Frank Baum; pigs: null → omitted),
 *   ISO 8601 duration, isAccessibleForFree; BreadcrumbList; chapter
 *   Audiobook with partOf on episode pages; WebSite + Organization on home;
 * - /<lang>/sitemap.xml: published pages only (beta/draft never), lastmod,
 *   episode addresses for books, disabled languages 404;
 * - robots.txt keeps the disallow-all posture locally (no ALLOW_INDEXING in
 *   the build) and references no sitemap;
 * - Open Graph cards: absolute og:image (per-story cover convention is null
 *   → the committed default card), twitter summary_large_image;
 * - internal linking: collection hub links + the related-stories block.
 */
import { expect, type Page, test } from "@playwright/test";

const ORIGIN = "http://localhost:8787";
const TALE_PATH = "/en/stories/seed-the-three-little-pigs";
const BOOK_PATH = "/en/stories/seed-the-wonderful-wizard-of-oz";

/** All JSON-LD scripts on the page, parsed. */
async function jsonLdNodes(page: Page): Promise<Array<Record<string, unknown>>> {
	const raw = await page
		.locator('script[type="application/ld+json"]')
		.evaluateAll((scripts) => scripts.map((script) => script.textContent ?? ""));
	return raw.map((text) => JSON.parse(text) as Record<string, unknown>);
}

// ---------------------------------------------------------------------------
// Story page: canonical, hreflang, Open Graph, JSON-LD
// ---------------------------------------------------------------------------

test("the tale page declares canonical, hreflang self + x-default and the cover card", async ({
	page,
}) => {
	await page.goto(TALE_PATH);

	const canonical = page.locator('link[rel="canonical"]');
	await expect(canonical).toHaveAttribute("href", `${ORIGIN}${TALE_PATH}`);

	const self = page.locator('link[rel="alternate"][hreflang="en"]');
	await expect(self).toHaveAttribute("href", `${ORIGIN}${TALE_PATH}`);
	const xdefault = page.locator('link[rel="alternate"][hreflang="x-default"]');
	await expect(xdefault).toHaveAttribute("href", `${ORIGIN}${TALE_PATH}`);

	await expect(page.locator('meta[property="og:title"]')).toHaveCount(1);
	await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
		"content",
		`${ORIGIN}${TALE_PATH}`,
	);
	// The pigs tale has a published cover in the local seed (add-story-covers
	// 5.6): the preview image is its versioned OG frame; the default card for
	// a story without a cover is asserted in e2e/covers.spec.ts.
	await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
		"content",
		`${ORIGIN}/covers/en/seed-the-three-little-pigs-og.jpg?v=1`,
	);
	await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
		"content",
		"summary_large_image",
	);
});

test("the tale page emits a parseable Audiobook with the AI-narration disclosure", async ({
	page,
}) => {
	await page.goto(TALE_PATH);
	const nodes = await jsonLdNodes(page);

	const audiobook = nodes.find((node) => node["@type"] === "Audiobook");
	expect(audiobook).toBeTruthy();
	expect(audiobook?.name).toBe("The Three Little Pigs");
	expect(audiobook?.inLanguage).toBe("en");
	// The disclosure (seo-discovery "AI-narration disclosure").
	const readBy = audiobook?.readBy as { "@type": string; name: string };
	expect(readBy.name).toContain("AI");
	// The pigs tale is anonymous folk: no author is invented.
	expect(audiobook && "author" in audiobook).toBe(false);
	// Fully free content.
	expect(audiobook?.isAccessibleForFree).toBe(true);
	// 12-minute seed audio → ISO 8601.
	expect(audiobook?.duration).toBe("PT12M");

	const breadcrumbs = nodes.find((node) => node["@type"] === "BreadcrumbList");
	expect(breadcrumbs).toBeTruthy();
});

test("the book overview carries the original author and the paid reality", async ({ page }) => {
	await page.goto(BOOK_PATH);
	const nodes = await jsonLdNodes(page);
	const audiobook = nodes.find((node) => node["@type"] === "Audiobook");
	expect(audiobook?.author).toEqual({ "@type": "Person", name: "L. Frank Baum" });
	// Only chapter 1 of 3 is free: the book is NOT accessible for free.
	expect(audiobook?.isAccessibleForFree).toBe(false);
});

test("the episode page emits a chapter audiobook that is part of its book", async ({ page }) => {
	await page.goto(`${BOOK_PATH}/2`);
	const nodes = await jsonLdNodes(page);
	const chapter = nodes.find(
		(node) => node["@type"] === "Audiobook" && (node.url as string).endsWith("/2"),
	);
	expect(chapter).toBeTruthy();
	const partOf = chapter?.partOf as { name: string } | undefined;
	expect(partOf?.name).toBe("The Wonderful Wizard of Oz");
	expect(chapter?.isAccessibleForFree).toBe(false);

	await page.goto(`${BOOK_PATH}/1`);
	const freeNodes = await jsonLdNodes(page);
	const freeChapter = freeNodes.find(
		(node) => node["@type"] === "Audiobook" && (node.url as string).endsWith("/1"),
	);
	expect(freeChapter?.isAccessibleForFree).toBe(true);
});

// ---------------------------------------------------------------------------
// Home: WebSite + Organization, canonical
// ---------------------------------------------------------------------------

test("the home page links the site identity and canonicales to the language home", async ({
	page,
}) => {
	await page.goto("/en");
	const nodes = await jsonLdNodes(page);
	expect(nodes.find((node) => node["@type"] === "WebSite")).toBeTruthy();
	expect(nodes.find((node) => node["@type"] === "Organization")).toBeTruthy();
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}/en`);
	await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute(
		"href",
		`${ORIGIN}/en`,
	);
});

// ---------------------------------------------------------------------------
// Sitemap: published pages only, books' episodes, 404 for disabled languages
// ---------------------------------------------------------------------------

test("/en/sitemap.xml lists the published pages and excludes beta/draft", async ({ request }) => {
	const response = await request.get("/en/sitemap.xml");
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toContain("application/xml");
	const xml = await response.text();

	// Static pages of the language.
	for (const path of [
		"/en",
		"/en/stories",
		"/en/about",
		"/en/editorial-policy",
		"/en/terms",
		"/en/privacy",
		"/en/refund",
		"/en/imprint",
	]) {
		expect(xml, path).toContain(`<loc>${ORIGIN}${path}</loc>`);
	}
	// Published stories and their addresses.
	expect(xml).toContain(`${ORIGIN}${TALE_PATH}</loc>`);
	expect(xml).toContain(`${ORIGIN}${BOOK_PATH}</loc>`);
	// Episode addresses for the book (1..3) but none for the tale.
	for (const episode of [1, 2, 3]) {
		expect(xml).toContain(`<loc>${ORIGIN}${BOOK_PATH}/${episode}</loc>`);
	}
	expect(xml).not.toContain(`${TALE_PATH}/1</loc>`);
	// The second published book (both chapters free).
	expect(xml).toContain(`${ORIGIN}/en/stories/seed-the-sleepy-train</loc>`);
	expect(xml).toContain(`${ORIGIN}/en/stories/seed-the-sleepy-train/2</loc>`);
	// All three collection hubs.
	expect(xml).toContain(`${ORIGIN}/en/collections/seed-brothers-grimm</loc>`);
	expect(xml).toContain(`${ORIGIN}/en/collections/seed-oz-series</loc>`);
	expect(xml).toContain(`${ORIGIN}/en/collections/seed-bedtime-favourites</loc>`);
	// lastmod appears (stories and hubs carry it).
	expect(xml).toContain("<lastmod>");
	// Beta and draft never listed (published-only query layer).
	expect(xml).not.toContain("seed-beta-tale");
	expect(xml).not.toContain("seed-draft-story");
});

test("a disabled language has no sitemap", async ({ request }) => {
	// German is enabled (2026-12-01) and HAS a sitemap; Estonian is
	// excluded from Fabaluna entirely and never gets one.
	const german = await request.get("/de/sitemap.xml");
	expect(german.status()).toBe(200);
	const disabled = await request.get("/et/sitemap.xml");
	expect(disabled.status()).toBe(404);
});

// ---------------------------------------------------------------------------
// Robots: the local build has no ALLOW_INDEXING — disallow-all, no sitemap
// ---------------------------------------------------------------------------

test("robots.txt keeps the pre-launch disallow-all posture and references no sitemap", async ({
	request,
}) => {
	const response = await request.get("/robots.txt");
	expect(response.status()).toBe(200);
	const body = await response.text();
	expect(body).toContain("User-Agent: *");
	expect(body).toContain("Disallow: /");
	// Case-insensitive: the serializer capitalizes the field names.
	expect(/sitemap:/i.test(body)).toBe(false);
});

// ---------------------------------------------------------------------------
// The default card asset resolves
// ---------------------------------------------------------------------------

test("the default Open Graph card is served", async ({ request }) => {
	const response = await request.get("/og-default.jpg");
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toBe("image/jpeg");
});

// ---------------------------------------------------------------------------
// Internal linking: collection hubs + related stories (task 2.3)
// ---------------------------------------------------------------------------

test("the pigs tale links its collection hubs and a related story", async ({ page }) => {
	await page.goto(TALE_PATH);
	// Two memberships (Grimm + Bedtime favourites), each linking its hub.
	const collectionLink = page.getByRole("link", { name: "Brothers Grimm" });
	await expect(collectionLink).toHaveAttribute("href", "/en/collections/seed-brothers-grimm");
	await expect(page.getByRole("link", { name: "Bedtime favourites" })).toHaveAttribute(
		"href",
		"/en/collections/seed-bedtime-favourites",
	);
	// Related block: the bedtime book shares the Bedtime favourites
	// collection; self never appears in its own related list.
	await expect(page.getByRole("heading", { name: "More stories like this" })).toBeVisible();
	await expect(page.getByRole("link", { name: "The Sleepy Train" }).first()).toBeVisible();
	// Following the related link lands on a real page (server-rendered href).
	await page.getByRole("link", { name: "The Sleepy Train" }).first().click();
	await expect(page).toHaveURL("/en/stories/seed-the-sleepy-train");
});

test("the sleepy train links back into the bedtime collection hub", async ({ page }) => {
	await page.goto("/en/stories/seed-the-sleepy-train");
	await expect(page.getByRole("link", { name: "Bedtime favourites" })).toBeVisible();
});

// ---------------------------------------------------------------------------
// Static pages carry the metadata too
// ---------------------------------------------------------------------------

test("the about page canonicales and declares its card", async ({ page }) => {
	await page.goto("/en/about");
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}/en/about`);
	await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
		"content",
		`${ORIGIN}/og-default.jpg`,
	);
});

test("a legal page canonicalises like the other static pages (add-legal-pages)", async ({
	page,
}) => {
	await page.goto("/en/terms");
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}/en/terms`);
});

// ---------------------------------------------------------------------------
// Podcast feed (add-podcast-feed task 3.1): the per-language RSS document
// ---------------------------------------------------------------------------

test("/en/podcast.xml serves a directory-ready RSS channel of the free tales", async ({
	request,
}) => {
	const response = await request.get("/en/podcast.xml");
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toContain("application/rss+xml");
	const xml = await response.text();

	// RSS 2.0 root with the iTunes namespace.
	expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
	expect(xml).toContain('xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"');
	expect(xml).toContain(
		`<atom:link href="${ORIGIN}/en/podcast.xml" rel="self" type="application/rss+xml"/>`,
	);
	expect(xml).toContain("<channel>");
	expect(xml).toContain("<language>en</language>");
	// Directory-required channel metadata.
	expect(xml).toContain("<itunes:author>Fabaluna</itunes:author>");
	expect(xml).toContain("<itunes:type>episodic</itunes:type>");
	expect(xml).toContain("<itunes:explicit>false</itunes:explicit>");
	expect(xml).toContain('<itunes:category text="Kids &amp; Family">');
	expect(xml).toContain(`<itunes:image href="${ORIGIN}/podcast-art-en.png"/>`);
	expect(xml).toContain("<itunes:owner>");
	// The AI-narration disclosure, where directories read it (the baseline's
	// "directory-readable show description" scenario).
	expect(xml).toContain("narrated with AI voices");

	// Exactly one episode: the published tale. Books (Oz, Sleepy Train) mix
	// free and paid chapters, and beta/draft rows are never published — none
	// of them is a feed item (the published-only query layer).
	expect(xml.match(/<item>/g)?.length).toBe(1);
	expect(xml).toContain(`<guid isPermaLink="true">${ORIGIN}${TALE_PATH}</guid>`);
	expect(xml).toContain(`<link>${ORIGIN}${TALE_PATH}</link>`);
	expect(xml).not.toContain("seed-the-wonderful-wizard-of-oz");
	expect(xml).not.toContain("seed-the-sleepy-train");
	expect(xml).not.toContain("seed-beta-tale");
	expect(xml).not.toContain("seed-draft-story");

	// The enclosure is the public free-audio address (PUBLIC_AUDIO_BASE_URL +
	// the r2 key — locally the preview origin), with byte length and
	// audio/mpeg type; the duration rides in whole seconds (12-minute seed
	// audio).
	expect(
		xml.match(
			`<enclosure url="${ORIGIN}/en/seed-the-three-little-pigs/ch1-v1.mp3" length="\\d+" type="audio/mpeg"/>`,
		),
	).toBeTruthy();
	expect(xml).toContain("<itunes:duration>720</itunes:duration>");
});

test("a disabled language has no podcast feed", async ({ request }) => {
	// German is enabled (2026-12-01) and has its own channel; Estonian
	// (excluded from Fabaluna) never does.
	const german = await request.get("/de/podcast.xml");
	expect(german.status()).toBe(200);
	const disabled = await request.get("/et/podcast.xml");
	expect(disabled.status()).toBe(404);
});

test("the feed declares UTF-8 in its Content-Type", async ({ request }) => {
	// Without the charset browsers decode "—" in the title as "â€”".
	const response = await request.get("/en/podcast.xml");
	expect(response.headers()["content-type"]).toBe("application/rss+xml; charset=utf-8");
});

test("the committed per-language podcast channel art is served", async ({ request }) => {
	for (const lang of ["en", "de"]) {
		const response = await request.get(`/podcast-art-${lang}.png`);
		expect(response.status()).toBe(200);
		expect(response.headers()["content-type"]).toBe("image/png");
	}
});
