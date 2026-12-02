/**
 * Story covers on the site (add-story-covers task 5.6), against the seeded
 * local database. scripts/seed.ts --local gives three fixtures:
 *
 * - the pigs tale: a published cover (version 1);
 * - the Oz book: a book cover (version 2) and an OWN cover on episode 1
 *   (version 4) — episode 2 therefore falls back to the book cover;
 * - the sleepy train: no cover at all (default card, no image, no entry).
 *
 * The image files are not uploaded locally: the assertions cover the markup,
 * metadata, structured data and sitemap — never the pixels. Cover files live
 * under PUBLIC_AUDIO_BASE_URL, which is the app origin locally.
 */
import { expect, type Page, test } from "@playwright/test";

const ORIGIN = "http://localhost:8787";
const PIGS = "/en/stories/seed-the-three-little-pigs";
const OZ = "/en/stories/seed-the-wonderful-wizard-of-oz";
const TRAIN = "/en/stories/seed-the-sleepy-train";

const PIGS_LARGE = `${ORIGIN}/covers/en/seed-the-three-little-pigs-1200.webp?v=1`;
const OZ_BOOK_LARGE = `${ORIGIN}/covers/en/seed-the-wonderful-wizard-of-oz-1200.webp?v=2`;
const OZ_E01_LARGE = `${ORIGIN}/covers/en/seed-the-wonderful-wizard-of-oz-e01-1200.webp?v=4`;

const ILLUSTRATION_CLAUSE = "Illustration generated with AI and reviewed by a person.";

async function jsonLdNodes(page: Page): Promise<Array<Record<string, unknown>>> {
	const raw = await page
		.locator('script[type="application/ld+json"]')
		.evaluateAll((scripts) => scripts.map((script) => script.textContent ?? ""));
	return raw.map((text) => JSON.parse(text) as Record<string, unknown>);
}

async function audiobookImage(page: Page): Promise<unknown> {
	const nodes = await jsonLdNodes(page);
	return nodes.find((node) => node["@type"] === "Audiobook")?.image;
}

/** The `<url>` block of one page in the language sitemap. */
async function sitemapBlock(
	request: import("@playwright/test").APIRequestContext,
	path: string,
): Promise<string> {
	const xml = await (await request.get("/en/sitemap.xml")).text();
	const blocks = xml.split("<url>").slice(1);
	const block = blocks.find((candidate) => candidate.includes(`<loc>${ORIGIN}${path}</loc>`));
	if (!block) {
		throw new Error(`no sitemap entry for ${path}`);
	}
	return block;
}

test("a tale with a published cover shows it everywhere", async ({ page, request }) => {
	await page.goto(PIGS);

	const img = page.getByTestId("story-cover");
	await expect(img).toBeVisible();
	await expect(img).toHaveAttribute("src", PIGS_LARGE);
	await expect(img).toHaveAttribute("alt", "Three little pigs in front of their brick house");
	await expect(img).toHaveAttribute("width", "1200");
	await expect(img).toHaveAttribute("height", "1200");
	await expect(img).toHaveAttribute("loading", "eager");
	await expect(img).toHaveAttribute("fetchpriority", "high");

	await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
		"content",
		`${ORIGIN}/covers/en/seed-the-three-little-pigs-og.jpg?v=1`,
	);
	expect(await audiobookImage(page)).toEqual({
		"@type": "ImageObject",
		contentUrl: PIGS_LARGE,
		width: 1200,
		height: 1200,
		caption: "Three little pigs in front of their brick house",
	});
	await expect(page.getByTestId("disclosure")).toContainText(ILLUSTRATION_CLAUSE);
	// The approver is never shown.
	await expect(page.locator("body")).not.toContainText("Seed Approver");

	const block = await sitemapBlock(request, PIGS);
	expect(block).toContain(`<image:loc>${PIGS_LARGE}</image:loc>`);
});

test("a story without a cover has no image, no entry and the default card", async ({
	page,
	request,
}) => {
	await page.goto(TRAIN);

	await expect(page.getByTestId("story-cover")).toHaveCount(0);
	await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
		"content",
		`${ORIGIN}/og-default.png`,
	);
	expect(await audiobookImage(page)).toBeUndefined();
	const disclosure = page.getByTestId("disclosure");
	await expect(disclosure).toBeVisible();
	await expect(disclosure).not.toContainText(ILLUSTRATION_CLAUSE);

	const block = await sitemapBlock(request, TRAIN);
	expect(block).not.toContain("image:image");
});

test("the book page shows the book cover", async ({ page }) => {
	await page.goto(OZ);
	await expect(page.getByTestId("story-cover")).toHaveAttribute("src", OZ_BOOK_LARGE);
	await expect(page.getByTestId("story-cover")).toHaveAttribute(
		"alt",
		"Dorothy and Toto on the yellow brick road",
	);
});

test("an episode with its own cover uses it", async ({ page, request }) => {
	await page.goto(`${OZ}/1`);
	const img = page.getByTestId("story-cover");
	await expect(img).toHaveAttribute("src", OZ_E01_LARGE);
	await expect(img).toHaveAttribute("alt", "A cyclone lifting Dorothy's house into the sky");
	await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
		"content",
		`${ORIGIN}/covers/en/seed-the-wonderful-wizard-of-oz-e01-og.jpg?v=4`,
	);
	expect(await audiobookImage(page)).toMatchObject({ contentUrl: OZ_E01_LARGE });
	await expect(page.getByTestId("disclosure")).toContainText(ILLUSTRATION_CLAUSE);

	expect(await sitemapBlock(request, `${OZ}/1`)).toContain(
		`<image:loc>${OZ_E01_LARGE}</image:loc>`,
	);
});

test("an episode without its own cover falls back to the book cover", async ({ page, request }) => {
	await page.goto(`${OZ}/2`);
	const img = page.getByTestId("story-cover");
	await expect(img).toHaveAttribute("src", OZ_BOOK_LARGE);
	await expect(img).toHaveAttribute("alt", "Dorothy and Toto on the yellow brick road");
	await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
		"content",
		`${ORIGIN}/covers/en/seed-the-wonderful-wizard-of-oz-og.jpg?v=2`,
	);
	expect(await audiobookImage(page)).toMatchObject({ contentUrl: OZ_BOOK_LARGE });

	expect(await sitemapBlock(request, `${OZ}/2`)).toContain(
		`<image:loc>${OZ_BOOK_LARGE}</image:loc>`,
	);
});

test("an episode of a book without any cover has no image", async ({ page }) => {
	await page.goto(`${TRAIN}/1`);
	await expect(page.getByTestId("story-cover")).toHaveCount(0);
	await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
		"content",
		`${ORIGIN}/og-default.png`,
	);
});

/** The sources of one CSP directive. */
function cspSources(csp: string, directive: string): string[] {
	const part = csp.split(";").find((entry) => entry.trim().startsWith(`${directive} `));
	return part ? part.trim().split(/\s+/).slice(1) : [];
}

// Regression (found live on staging 2026-12-02): covers come from the R2
// public bucket in staging/production, but img-src only allowed 'self' —
// the <img> and the lock-screen artwork were blocked while every curl check
// passed. Locally the bucket is same-origin, so pin the rule instead: every
// host allowed to serve public audio must also be allowed to serve images.
test("the CSP lets images load from the public bucket host", async ({ request }) => {
	for (const path of [PIGS, "/en/signin"]) {
		const csp = (await request.get(path)).headers()["content-security-policy"] ?? "";
		const media = cspSources(csp, "media-src").filter((source) => source.startsWith("https://"));
		expect(media.length, `${path} media-src has the public bucket host`).toBeGreaterThan(0);
		expect(cspSources(csp, "img-src"), `${path} img-src`).toEqual(expect.arrayContaining(media));
	}
});

// Covers in listings (add-story-covers decision 11, content-catalog "Covers
// in story listings"): cards show the 512 cover (lazy) or the placeholder
// tile; tonight's story shows its cover eagerly.
test("the catalog shows covers on cards and the placeholder without one", async ({ page }) => {
	await page.goto("/en/stories");
	const pigsCard = page.locator("li", { has: page.locator(`a[href="${PIGS}"]`) });
	const thumb = pigsCard.getByTestId("cover-thumb");
	await expect(thumb).toHaveAttribute(
		"src",
		`${ORIGIN}/covers/en/seed-the-three-little-pigs-512.webp?v=1`,
	);
	await expect(thumb).toHaveAttribute("loading", "lazy");
	expect(await thumb.getAttribute("alt")).toBeTruthy();

	const trainCard = page.locator("li", { has: page.locator(`a[href="${TRAIN}"]`) });
	await expect(trainCard.getByTestId("cover-thumb")).toHaveCount(0);
	await expect(trainCard.getByTestId("cover-placeholder")).toHaveAttribute("aria-hidden", "true");
});

test("tonight's story and the home cards carry a cover or the placeholder", async ({ page }) => {
	await page.goto("/en");
	const tonight = page.locator("section[aria-labelledby='tonights-story']");
	const tonightCover = tonight.locator(
		"[data-testid='cover-thumb'], [data-testid='cover-placeholder']",
	);
	await expect(tonightCover).toHaveCount(1);
	if ((await tonight.getByTestId("cover-thumb").count()) > 0) {
		await expect(tonight.getByTestId("cover-thumb")).toHaveAttribute("loading", "eager");
	}
	const cards = page.locator("section[aria-labelledby='highlights'] li");
	const count = await cards.count();
	for (let i = 0; i < count; i++) {
		await expect(
			cards.nth(i).locator("[data-testid='cover-thumb'], [data-testid='cover-placeholder']"),
		).toHaveCount(1);
	}
});

// A tap on a card's cover opens the story: the title link is stretched over
// the whole card, so the cover (or placeholder) sits under that link. The
// click goes to the cover's centre by coordinates, the way a finger lands.
test("tapping a cover in the catalog opens the story", async ({ page }) => {
	for (const [href, testId] of [
		[PIGS, "cover-thumb"],
		[TRAIN, "cover-placeholder"],
	] as const) {
		await page.goto("/en/stories");
		const card = page.locator("li", { has: page.locator(`a[href="${href}"]`) });
		const box = await card.getByTestId(testId).boundingBox();
		expect(box, `${testId} is laid out`).not.toBeNull();
		if (!box) return;
		await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		await expect(page).toHaveURL(new RegExp(`${href}$`));
	}
});

test("tapping tonight's cover opens tonight's story", async ({ page }) => {
	await page.goto("/en");
	const tonight = page.locator("section[aria-labelledby='tonights-story']");
	const coverLink = tonight.locator("a[aria-hidden='true']");
	await expect(coverLink).toHaveAttribute("tabindex", "-1");
	const href = await coverLink.getAttribute("href");
	await coverLink.click();
	await expect(page).toHaveURL(new RegExp(`${href}$`));
});
