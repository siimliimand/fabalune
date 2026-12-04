/**
 * The public page tree of add-story-pages (task 5.3), against the seeded
 * local database (scripts/seed.ts --local provides the fixtures; the web
 * server is the OpenNext preview Worker on :8787, whose ISR pages read that
 * same local D1 emulation).
 *
 * Seed fixtures the assertions lean on (seed.ts):
 * - tale  /en/stories/seed-the-three-little-pigs        free, ready 12-min audio (est 4 min —
 *         the displayed length follows the narration: 12 min)
 * - book  /en/stories/seed-the-wonderful-wizard-of-oz   free_chapters 1 → ep1 free, ep2-3 paid, est 21 min total
 * - beta  /en/stories/seed-beta-tale                    visible with beta label + noindex, no audio
 * - draft /en/stories/seed-draft-story                  unreachable (404)
 * - collections seed-brothers-grimm (pigs), seed-oz-series (Oz)
 *
 * The published tales of "en" are exactly the pigs tale (beta/draft excluded),
 * so tonight's story is deterministic: the pigs tale; the highlight row is Oz.
 */
import { expect, type Page, test } from "@playwright/test";

/**
 * Phones show the catalog filters behind one "Filter" disclosure
 * (refine-bedtime-ritual task 5.1); open it when present so the same tests
 * run on desktop and in the device matrix.
 */
async function openCatalogFilters(page: Page): Promise<void> {
	const toggle = page.getByRole("button", { name: /^Filter/ });
	if (await toggle.isVisible()) {
		await toggle.click();
	}
}

const TALE_PATH = "/en/stories/seed-the-three-little-pigs";
const BOOK_PATH = "/en/stories/seed-the-wonderful-wizard-of-oz";
const BETA_PATH = "/en/stories/seed-beta-tale";

// ---------------------------------------------------------------------------
// Chooser and home
// ---------------------------------------------------------------------------

test("the home page highlights tonight's story and the catalog", async ({ page }) => {
	await page.goto("/en");
	// Tonight's story: the only published tale of the language.
	await expect(page.getByRole("heading", { name: "Tonight's story" })).toBeVisible();
	await expect(page.getByRole("link", { name: "The Three Little Pigs" }).first()).toBeVisible();
	// Draft and beta never appear on the home page (spec "Draft never on the
	// home page").
	await expect(page.getByText("The Seed Beta Tale")).toHaveCount(0);
	await expect(page.getByText("Seed Draft Story")).toHaveCount(0);
	// Highlights: the catalog minus tonight's story — the Oz book.
	await expect(page.getByRole("heading", { name: "More stories" })).toBeVisible();
	await expect(page.getByRole("link", { name: "The Wonderful Wizard of Oz" })).toBeVisible();
});

// The "how a story is made" section on each language home, after the
// highlights, in that language, linking that language's editorial policy
// (refine-chooser-front-door task 5.3, content-catalog "How a story is made
// on the home page").
test("the how-made section follows the highlights and links the language's policy", async ({
	page,
}) => {
	await page.goto("/en");
	const en = page.locator('section[aria-labelledby="how-made-heading"]');
	await expect(en).toBeVisible();
	await expect(en).toContainText("How a Fabaluna story is made");
	await expect(en).toContainText("she outwits her with a quick trick");
	// After the highlights (or the empty state when there are none).
	const enOrder = await page.evaluate(() => {
		const section = document.querySelector('section[aria-labelledby="how-made-heading"]');
		const host = document.getElementById("highlights")?.closest("section");
		if (!section) {
			return "missing";
		}
		if (!host) {
			return "ok";
		}
		return section.getBoundingClientRect().top >= host.getBoundingClientRect().bottom
			? "ok"
			: "overlap";
	});
	expect(enOrder).toBe("ok");
	await en.getByRole("link", { name: "Read our editorial policy" }).click();
	await expect(page).toHaveURL(/\/en\/editorial-policy$/);
	await expect(page.getByText(/retelling keeps the plot/i)).toBeVisible();

	await page.goto("/de");
	const de = page.locator('section[aria-labelledby="how-made-heading"]');
	await expect(de).toBeVisible();
	await expect(de).toContainText("Wie eine Fabaluna-Geschichte entsteht");
	await expect(de).toContainText("ohne dass die Hexe in den Ofen gestoßen wird");
	await de.getByRole("link", { name: "Unsere Redaktionsgrundsätze lesen" }).click();
	await expect(page).toHaveURL(/\/de\/redaktionelle-grundsaetze$/);
	await expect(page.getByText(/behält die Handlung/i)).toBeVisible();
});

// ---------------------------------------------------------------------------
// Catalog and filters
// ---------------------------------------------------------------------------

test("the catalog lists the published stories in the initial HTML", async ({ page }) => {
	await page.goto("/en/stories");
	await openCatalogFilters(page);
	await expect(page.getByRole("heading", { name: "All stories" })).toBeVisible();
	await expect(page.getByRole("link", { name: "The Three Little Pigs" })).toBeVisible();
	await expect(page.getByRole("link", { name: "The Wonderful Wizard of Oz" })).toBeVisible();
	// Only published versions are listed (spec "Catalog browsing").
	await expect(page.getByText("The Seed Beta Tale")).toHaveCount(0);
	await expect(page.getByText("Seed Draft Story")).toHaveCount(0);
});

// The filters (type, age overlap, length, collection) appear only once a
// language has CATALOG_FILTER_MIN (20) stories (fix-design-review-findings,
// content-catalog "Catalog browsing"); the e2e seed has a handful, so the
// interactive behaviour is pinned by tests/unit/catalog-filters.test.ts (the
// filter semantics) and tests/unit/catalog-size.test.ts (what renders at which
// size), and was run end to end once with the threshold lowered.
test("a small catalog shows every story and no filter controls", async ({ page }) => {
	await page.goto("/en/stories");
	await expect(page.getByRole("link", { name: "The Three Little Pigs" })).toBeVisible();
	await expect(page.getByRole("link", { name: "The Wonderful Wizard of Oz" })).toBeVisible();
	await expect(page.getByRole("link", { name: "The Sleepy Train" })).toBeVisible();
	await expect(page.getByRole("button", { name: /^Filter/ })).toHaveCount(0);
	await expect(page.getByLabel("Listening length")).toHaveCount(0);
	await expect(page.getByLabel("Type")).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// Tale page
// ---------------------------------------------------------------------------

test("the tale page shows text, the about block, the disclosure and the free player", async ({
	page,
}) => {
	await page.goto(TALE_PATH);
	await expect(
		page.getByRole("heading", { level: 1, name: "The Three Little Pigs" }),
	).toBeVisible();
	// Age guidance is on the page (content-catalog "Age guidance"). The
	// related-stories block (add-seo-base) adds cards that can repeat the
	// ages line — the page's own meta line is the first match in DOM order.
	await expect(page.getByText("Ages 3–7").first()).toBeVisible();
	// The full text (seed paragraphs) renders.
	await expect(
		page.getByText("Once upon a time three little pigs left home to build houses of their own."),
	).toBeVisible();
	// The human-edited about block: the disclosure names the editor
	// (add-pipeline-cli records story_i18n.edited_by; the seed backfills it)
	// and keeps the reviewer line.
	await expect(page.getByRole("heading", { name: "About this tale" })).toBeVisible();
	// PRODUCT.md's binding wording (refine-bedtime-ritual 4.1).
	const disclosure = page.getByTestId("disclosure");
	await expect(disclosure).toContainText(
		// The seed's editor is also its reviewer: one merged clause names them once.
		"Public-domain classic, retold with AI, edited and reviewed by seed. Narrated by AI voices.",
	);
	await expect(disclosure).not.toContainText("· Reviewed by");
	// The free player points at the stream endpoint (playback itself is
	// proven by stream.spec.ts; this pins the page composition).
	const audio = page.locator("audio");
	await expect(audio).toHaveCount(1);
	await expect(audio).toHaveAttribute("preload", "none");
	const src = await audio.getAttribute("src");
	expect(src).toMatch(/^\/api\/stream\/[a-zA-Z0-9]+$/);
	// Breadcrumbs back to catalog and home.
	await page
		.getByRole("navigation", { name: "Breadcrumb" })
		.getByRole("link", { name: "Stories" })
		.click();
	await expect(page).toHaveURL(/\/en\/stories$/);
});

// ---------------------------------------------------------------------------
// Book overview, episodes, locked panel
// ---------------------------------------------------------------------------

test("the book overview lists episodes in order with free/paid markers", async ({ page }) => {
	await page.goto(BOOK_PATH);
	const episodes = page.getByRole("heading", { name: "Chapters" });
	await expect(episodes).toBeVisible();
	// In order: 1..3, each with its marker (free_chapters = 1).
	const list = page
		.locator("ul")
		.filter({ has: page.getByRole("link", { name: /Chapter 1: The Cyclone/ }) });
	await expect(list.getByRole("link", { name: /1\. Chapter 1: The Cyclone/ })).toBeVisible();
	await expect(
		list.getByRole("link", { name: /2\. Chapter 2: The Council with the Munchkins/ }),
	).toBeVisible();
	await expect(
		list.getByRole("link", { name: /3\. Chapter 3: How Dorothy Saved the Scarecrow/ }),
	).toBeVisible();
	await expect(list.getByText("Free", { exact: true })).toHaveCount(1);
	await expect(list.getByText("With subscription")).toHaveCount(2);
});

test("a free episode plays, a locked episode shows text with the locked panel", async ({
	page,
}) => {
	// Episode 1 is free: text + player.
	await page.goto(`${BOOK_PATH}/1`);
	await expect(
		page.getByRole("heading", { level: 1, name: "Chapter 1: The Cyclone" }),
	).toBeVisible();
	await expect(page.locator("audio")).toHaveCount(1);
	await expect(page.getByText("Dorothy lived on the flat gray prairie")).toBeVisible();
	await expect(page.getByText("This chapter is part of the subscription")).toHaveCount(0);

	// Episode 2 is paid: the SAME text stays readable, the player is replaced
	// by the locked panel (no price, no checkout).
	await page.goto(`${BOOK_PATH}/2`);
	await expect(
		page.getByRole("heading", { level: 1, name: "Chapter 2: The Council with the Munchkins" }),
	).toBeVisible();
	await expect(page.locator("audio")).toHaveCount(0);
	await expect(page.getByText("Dorothy stepped out into the sunshine")).toBeVisible();
	await expect(page.getByText("This chapter is part of the subscription")).toBeVisible();
	await expect(
		page.getByText("Subscriptions open soon — until then, read on below."),
	).toBeVisible();
	// The panel's one action today: sign in (favorites + resume exist for
	// free accounts now) — the critique's P1, the panel was a dead end.
	await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
});

test("episode navigation moves between neighbours and the overview", async ({ page }) => {
	await page.goto(`${BOOK_PATH}/2`);
	// Previous → episode 1.
	await page.getByRole("link", { name: "Previous chapter" }).click();
	await expect(page).toHaveURL(`${BOOK_PATH}/1`);
	await expect(
		page.getByRole("heading", { level: 1, name: "Chapter 1: The Cyclone" }),
	).toBeVisible();
	// From episode 1 only "next" exists — and back to the overview.
	await page.getByRole("link", { name: "All chapters" }).click();
	await expect(page).toHaveURL(BOOK_PATH);
	await expect(page.getByRole("heading", { name: "Chapters" })).toBeVisible();
	// From the overview into the last episode, where "next" is gone.
	await page.getByRole("link", { name: /3\. Chapter 3/ }).click();
	await expect(page).toHaveURL(`${BOOK_PATH}/3`);
	await expect(page.getByRole("link", { name: "Next chapter" })).toHaveCount(0);
	await expect(page.getByRole("link", { name: "Previous chapter" })).toBeVisible();
});

// ---------------------------------------------------------------------------
// Collection hubs
// ---------------------------------------------------------------------------

test("the collection hub lists the collection's published stories", async ({ page }) => {
	await page.goto("/en/collections/seed-brothers-grimm");
	await expect(page.getByRole("heading", { level: 1, name: "Brothers Grimm" })).toBeVisible();
	await expect(page.getByRole("link", { name: "The Three Little Pigs" })).toBeVisible();
	await expect(page.getByRole("link", { name: "The Wonderful Wizard of Oz" })).toHaveCount(0);

	await page.goto("/en/collections/seed-oz-series");
	await expect(page.getByRole("heading", { level: 1, name: "Oz Series" })).toBeVisible();
	await expect(page.getByRole("link", { name: "The Wonderful Wizard of Oz" })).toBeVisible();
});

// ---------------------------------------------------------------------------
// Beta handling
// ---------------------------------------------------------------------------

test("the beta version shows the beta label and instructs search engines not to index", async ({
	page,
	request,
}) => {
	const response = await request.get(BETA_PATH);
	expect(response.status()).toBe(200);
	const html = await response.text();
	expect(html).toMatch(/<meta[^>]+name="robots"[^>]+content="noindex/);

	await page.goto(BETA_PATH);
	await expect(page.getByRole("heading", { level: 1, name: /The Seed Beta Tale/ })).toBeVisible();
	await expect(page.getByText("Beta", { exact: true })).toBeVisible();
	// No ready audio is attached on purpose: the page must render its note.
	await expect(page.getByText("Audio narration for this story is on its way.")).toBeVisible();
	await expect(page.locator("audio")).toHaveCount(0);
	// The beta note explains the state.
	await expect(page.getByText("This language version is in beta")).toBeVisible();
});

// ---------------------------------------------------------------------------
// 404 paths (spec: respond as if the page does not exist)
// ---------------------------------------------------------------------------

test("the 404 paths all refuse to render", async ({ request }) => {
	const cases: Array<[string, string]> = [
		["a disabled language", "/de/stories"],
		["a wrong section word", "/en/geschichten"],
		["the collections word without a slug", "/en/collections"],
		["a wrong section word under a slug", "/en/geschichten/seed-the-three-little-pigs"],
		["a draft slug", "/en/stories/seed-draft-story"],
		["an unknown story slug", "/en/stories/does-not-exist"],
		["a non-numeric episode", `${BOOK_PATH}/two`],
		["an episode number of zero", `${BOOK_PATH}/0`],
		["an out-of-range episode", `${BOOK_PATH}/99`],
		["an episode address of a tale", `${TALE_PATH}/1`],
		["an unknown collection", "/en/collections/does-not-exist"],
		["an unknown language on a legal page", "/xx/terms"],
	];
	for (const [label, path] of cases) {
		const response = await request.get(path);
		expect(response.status(), label).toBe(404);
	}
});

test("the about and editorial-policy pages render from the message copy", async ({ page }) => {
	await page.goto("/en/about");
	await expect(page.getByRole("heading", { name: "About Fabaluna" })).toBeVisible();
	await expect(page.getByText(/public domain/i).first()).toBeVisible();
	await page.goto("/en/editorial-policy");
	await expect(page.getByRole("heading", { name: "Editorial policy" })).toBeVisible();
	await expect(page.getByText(/public-domain source/i).first()).toBeVisible();
});

test("the four legal pages render from the message copy (add-legal-pages)", async ({ page }) => {
	await page.goto("/en/terms");
	await expect(page.getByRole("heading", { name: "Terms of use" })).toBeVisible();
	await expect(page.getByText(/narrated by AI voices/i).first()).toBeVisible();
	await expect(page.getByText(/Estonian law/i).first()).toBeVisible();

	await page.goto("/en/privacy");
	await expect(page.getByRole("heading", { name: "Privacy policy" })).toBeVisible();
	await expect(page.getByText(/no cookie banner/i).first()).toBeVisible();
	await expect(page.getByText(/Andmekaitse Inspektsioon/i).first()).toBeVisible();

	await page.goto("/en/refund");
	await expect(page.getByRole("heading", { name: "Refund policy" })).toBeVisible();
	await expect(page.getByText(/14-day money-back/i).first()).toBeVisible();
	await expect(page.getByText(/merchant of record/i).first()).toBeVisible();

	await page.goto("/en/imprint");
	await expect(page.getByRole("heading", { name: "Imprint" })).toBeVisible();
	// The operator block carries the registered details (owner-filled
	// 2026-12-01; the placeholder discipline keeps any future missing
	// field visibly bracketed).
	await expect(page.getByText("SeoWeb OÜ").first()).toBeVisible();
	await expect(page.getByText(/12629973/)).toBeVisible();
	await expect(page.getByText("Siim Liimand")).toBeVisible();
	await expect(page.getByText("+372 5647 1230")).toBeVisible();
	await expect(page.getByText("hello@fabaluna.com").first()).toBeVisible();
});

test("the pricing page shows both plans, no purchase action, and the refund and terms links", async ({
	page,
}) => {
	await page.goto("/en/pricing");
	await expect(page.getByRole("heading", { name: "Pricing", level: 1 })).toBeVisible();
	const plans = page.locator('[data-testid^="plan-"]');
	await expect(plans).toHaveCount(2);
	await expect(plans.first()).toContainText("€24");
	await expect(plans.first()).toContainText("VAT included");
	await expect(plans.nth(1)).toContainText("€2.99");
	await expect(page.getByTestId("pricing-status")).toContainText("Subscriptions open soon");
	await expect(page.getByRole("link", { name: "Start listening free" })).toHaveAttribute(
		"href",
		"/en",
	);
	await expect(page.getByRole("button", { name: /subscribe|buy/i })).toHaveCount(0);
	await expect(page.getByText(/Paddle/).first()).toBeVisible();
	await expect(page.getByRole("link", { name: "Refund policy" })).toHaveAttribute(
		"href",
		"/en/refund",
	);
	await expect(page.getByRole("link", { name: "Terms of use" })).toHaveAttribute(
		"href",
		"/en/terms",
	);
	await expect(page.getByText(/narrated by AI voices/i).first()).toBeVisible();
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/en\/pricing$/);
	await expect(page.locator('link[rel="alternate"][hreflang="de"]')).toHaveAttribute(
		"href",
		/\/de\/preise$/,
	);
});

test("the German pricing page lives at /de/preise and the English-named address redirects", async ({
	page,
}) => {
	await page.goto("/de/pricing");
	await expect(page).toHaveURL(/\/de\/preise$/);
	await expect(page.getByRole("heading", { name: "Preise", level: 1 })).toBeVisible();
	const plans = page.locator('[data-testid^="plan-"]');
	await expect(plans.first()).toContainText("24 €");
	await expect(plans.nth(1)).toContainText("2,99 €");
	await expect(page.getByRole("link", { name: "Rückerstattung" }).first()).toHaveAttribute(
		"href",
		"/de/rueckerstattung",
	);
});

test("the footer links every page to the legal pages", async ({ page }) => {
	await page.goto(TALE_PATH);
	for (const [label, path] of [
		["Pricing", "/en/pricing"],
		["Terms", "/en/terms"],
		["Privacy", "/en/privacy"],
		["Refunds", "/en/refund"],
		["Imprint", "/en/imprint"],
	] as const) {
		await expect(page.getByRole("contentinfo").getByRole("link", { name: label })).toHaveAttribute(
			"href",
			path,
		);
	}
});

test("no analytics beacon renders while its token is unconfigured (the pinned default)", async ({
	page,
}) => {
	// launch-free-mvp task 2.3: the cookieless Web Analytics beacon renders
	// ONLY while CLOUDFLARE_WEB_ANALYTICS_TOKEN is configured. Local/CI never
	// sets it, so every page — home here, and the whole language tree shares
	// the layout — must carry zero beacon script tags and make no request to
	// the beacon hosts (the CSP whitelists the hosts, the component is the
	// gate).
	await page.goto("/en");
	const beaconTags = await page.locator('script[src*="cloudflareinsights.com"]').count();
	expect(beaconTags).toBe(0);
});
