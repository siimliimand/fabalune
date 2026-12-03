/**
 * Smoke suite: cheap request-level pins against the preview Worker
 * (playwright.config.ts webServer: `pnpm preview`, port 8787) that need no
 * browser interaction — route statuses for unknown params, the security /
 * indexing-gate response headers, robots.txt and the health probe.
 *
 * Pins the 2026-11-26 validation-audit findings A1/A2/A9 and D-M1:
 * unknown story and language slugs render 404 (A1/A2), the flag-less build
 * sends `X-Robots-Tag: noindex, nofollow` plus the always-on security
 * headers (A9, next.config.ts headers()), robots.txt disallows all crawlers
 * (decision 13) and the health probe's buildVersion equals the genuine Next
 * build id in .next/BUILD_ID (D-M1 — fails loudly if the resolution in
 * src/app/api/health/route.ts ever changes).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const REPO_ROOT = join(fileURLToPath(new URL("..", import.meta.url)));

test("the root address serves the language chooser", async ({ page }) => {
	// The root is the static language chooser (localization spec): exactly
	// the enabled languages, each named in its own language. English and
	// German (German enabled 2026-12-01) — a disabled language must not
	// appear.
	await page.goto("/");
	// exact: the how-made section's h2 ("How a Fabaluna story is made",
	// refine-chooser-front-door) also contains the name.
	await expect(page.getByRole("heading", { name: "Fabaluna", exact: true })).toBeVisible();
	const english = page.getByRole("link", { name: /^English/ });
	await expect(english).toBeVisible();
	await expect(english).toHaveAttribute("href", "/en");
	const german = page.getByRole("link", { name: /^Deutsch/ });
	await expect(german).toBeVisible();
	await expect(german).toHaveAttribute("href", "/de");
	await expect(page.getByText("Placeholder home page.")).toHaveCount(0);

	// Enrich-language-chooser: each row carries a lead in its own language.
	await expect(german).toContainText("Klassische Geschichten für Kinder");
	await expect(german).toHaveAttribute("lang", "de");
	await expect(english).toContainText("Classic stories for children");

	// The up-front statement, incl. the AI-voices disclosure (the front-door
	// one-sentence statement, refine-chooser-front-door).
	await expect(page.getByText("Narrated by AI voices, with no ads and no trackers")).toBeVisible();

	// The shared footer: disclosure line + legal links that resolve.
	const footer = page.getByRole("contentinfo");
	await expect(footer).toContainText("narrated with AI voices");
	for (const name of ["Terms", "Privacy", "Refunds", "Imprint"]) {
		await expect(footer.getByRole("link", { name })).toBeVisible();
	}
	await expect(footer.getByRole("link", { name: "Imprint" })).toHaveAttribute(
		"href",
		"/en/imprint",
	);

	// WebSite + Organization structured data parses.
	const nodes = await page
		.locator('script[type="application/ld+json"]')
		.evaluateAll((els) => els.map((el) => JSON.parse(el.textContent ?? "")));
	expect(nodes.map((n) => n["@type"]).sort()).toEqual(["Organization", "WebSite"]);
});

test("the chooser does not redirect or track, whatever the browser prefers", async ({
	browser,
}) => {
	const context = await browser.newContext({ locale: "de-DE" });
	const page = await context.newPage();
	const requests: string[] = [];
	page.on("request", (r) => requests.push(new URL(r.url()).pathname));
	const response = await page.goto("/");
	expect(response?.status()).toBe(200);
	expect(new URL(page.url()).pathname).toBe("/");
	expect(requests.some((p) => p.startsWith("/api/") || p.includes("beacon"))).toBe(false);
	// Even on a short phone the first language row is in view.
	await page.setViewportSize({ width: 375, height: 667 });
	await expect(page.getByRole("link", { name: /^English/ })).toBeInViewport();
	await context.close();
});

test("an unknown story slug renders 404", async ({ request }) => {
	// No seed story carries this slug: the story page's getStoryPage miss
	// must notFound(), not render an empty article.
	const response = await request.get("/en/stories/does-not-exist");
	expect(response.status()).toBe(404);
});

test("an unknown language segment renders 404", async ({ request }) => {
	// "xx" is not an enabled language: src/app/[lang]/(site)/layout.tsx gates on
	// isLang and renders the 404 page (there is no middleware in the stack).
	const response = await request.get("/xx/stories/whatever");
	expect(response.status()).toBe(404);
});

test("the home address of a disabled language renders 404", async ({ request }) => {
	// Localization spec, chooser scenario "Disabled language requested
	// directly": /et is not enabled (Estonian is excluded from Fabaluna
	// entirely) — the page does not exist.
	const response = await request.get("/et");
	expect(response.status()).toBe(404);
});

test("responses carry the indexing gate and security headers", async ({ request }) => {
	// The preview build runs without ALLOW_INDEXING, so every route must
	// carry the noindex header (decision 13), and the always-on security
	// headers from next.config.ts headers() must not regress.
	const response = await request.get("/");
	expect(response.status()).toBe(200);
	const headers = response.headers();
	expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
	// HSTS: one year minimum, as pinned in next.config.ts.
	expect(headers["strict-transport-security"]).toContain("max-age=31536000");
	// CSP: present with the meaningful default-src baseline (nonces are
	// forbidden on public pages — they would disable ISR).
	expect(headers["content-security-policy"]).toContain("default-src 'self'");
	expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
	expect(headers["x-powered-by"]).toBeUndefined();
});

test("robots.txt disallows every crawler in the flag-less build", async ({ request }) => {
	// ALLOW_INDEXING is absent from the preview build environment, so
	// src/app/robots.ts must emit the disallow-all rules: forgetting the
	// flag fails safe (decision 13).
	const response = await request.get("/robots.txt");
	expect(response.status()).toBe(200);
	const body = await response.text();
	expect(body).toContain("User-Agent: *");
	expect(body).toContain("Disallow: /");
});

test("the health probe reports ok and the genuine build id", async ({ request }) => {
	// End-to-end pin of the build-version mechanism (audit D-M1): the OpenNext
	// adapter sets NEXT_BUILD_ID from .next/BUILD_ID at worker module init and
	// the health route reports it (see src/app/api/health/route.ts) — if the
	// resolution ever changes, this strict equality fails loudly. Read inside
	// the test so the webServer build (`pnpm preview` rebuilds first) has
	// already produced the file.
	const buildId = readFileSync(join(REPO_ROOT, ".next", "BUILD_ID"), "utf8").trim();
	const response = await request.get("/api/health");
	expect(response.status()).toBe(200);
	const health = (await response.json()) as {
		status: string;
		buildVersion: string;
		dbReachable: boolean;
	};
	expect(health.status).toBe("ok");
	expect(health.dbReachable).toBe(true);
	expect(health.buildVersion).toBe(buildId);
	console.log(`[smoke] buildVersion === BUILD_ID === ${buildId}`);
});
