/**
 * add-language-switcher end to end (tasks 5.1–5.4), against the OpenNext
 * preview Worker with the seeded local database.
 *
 * Seed facts: English tales/books only (no seeded German story), so "Also in"
 * is pinned here for the single-language case; the real bilingual jump
 * (hansel-and-gretel en ↔ de) is verified on the deployed sites, and the
 * link-building rules are pinned in tests/unit/other-language-links.test.ts.
 */
import { expect, type Page, test } from "@playwright/test";

const html = (page: Page) => page.locator("html");

// ---------------------------------------------------------------------------
// 5.1 — the header control on every page type, in both languages
// ---------------------------------------------------------------------------

for (const path of [
	"/en",
	"/en/stories",
	"/en/stories/seed-the-three-little-pigs",
	"/en/about",
	"/de",
	"/de/ueber-uns",
]) {
	test(`the language control is in the header of ${path}`, async ({ page }) => {
		await page.goto(path);
		await expect(page.getByTestId("language-switcher")).toBeVisible();
	});
}

test("the control lists the other language and the chooser, and its links resolve", async ({
	page,
}) => {
	await page.goto("/en/about");
	const control = page.getByTestId("language-switcher");
	await control.locator("summary").click();
	const german = control.getByRole("link", { name: "Deutsch" });
	await expect(german).toBeVisible();
	// The switcher keeps the current page (fix-site-review-findings 4.9):
	// /en/about → its German translation, not the German home.
	await expect(german).toHaveAttribute("href", "/de/ueber-uns");
	await expect(german).toHaveAttribute("data-home-href", "/de");
	await expect(german).toHaveAttribute("lang", "de");
	// The current language is not offered; the chooser is.
	await expect(control.getByRole("link", { name: "English" })).toHaveCount(0);
	const all = control.getByRole("link", { name: "All languages" });
	await expect(all).toHaveAttribute("href", "/");

	await german.click();
	await expect(page).toHaveURL(/\/de\/ueber-uns$/);

	// And back from German: English + "Alle Sprachen".
	const back = page.getByTestId("language-switcher");
	await back.locator("summary").click();
	await expect(back.getByRole("link", { name: "English" })).toHaveAttribute("href", "/en/about");
	await expect(back.getByRole("link", { name: "Alle Sprachen" })).toHaveAttribute("href", "/");
});

test("the control works from the keyboard", async ({ page }) => {
	await page.goto("/en");
	const summary = page.getByTestId("language-switcher").locator("summary");
	await summary.focus();
	await page.keyboard.press("Enter");
	await expect(page.getByRole("link", { name: "Deutsch" })).toBeVisible();
	await page.keyboard.press("Tab");
	await expect(page.getByRole("link", { name: "Deutsch" })).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/\/de$/);
});

// ---------------------------------------------------------------------------
// 5.2 — "Also in": nothing for a single-language story
// ---------------------------------------------------------------------------

test("a single-language story shows no other-language line", async ({ page }) => {
	await page.goto("/en/stories/seed-the-three-little-pigs");
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	await expect(page.getByTestId("other-languages")).toHaveCount(0);
	await page.goto("/en/stories/seed-the-sleepy-train/1");
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	await expect(page.getByTestId("other-languages")).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 5.3 — nothing stored; the header fits at 320 px
// ---------------------------------------------------------------------------

test("switching language stores nothing and the root still shows the chooser", async ({
	page,
	context,
}) => {
	await page.goto("/en");
	await page.getByTestId("language-switcher").locator("summary").click();
	await page.getByRole("link", { name: "Deutsch" }).click();
	await expect(page).toHaveURL(/\/de$/);
	expect(await context.cookies()).toEqual([]);
	expect(await page.evaluate(() => localStorage.length)).toBe(0);
	const response = await page.goto("/");
	expect(response?.status()).toBe(200);
	expect(new URL(page.url()).pathname).toBe("/");
	await expect(page.getByRole("link", { name: /English/ }).first()).toBeVisible();
});

for (const width of [320, 360]) {
	test(`the header fits at ${width} px with the control open`, async ({ page }) => {
		await page.setViewportSize({ width, height: 640 });
		await page.goto("/en");
		await page.getByTestId("language-switcher").locator("summary").click();
		await expect(page.getByRole("link", { name: "Deutsch" })).toBeInViewport({ ratio: 1 });
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
		);
		expect(overflow).toBeLessThanOrEqual(0);
		if (width >= 360) {
			// One row: the wordmark and the controls share a line.
			const tops = await page.evaluate(() => {
				const header = document.querySelector("header");
				return [
					header?.querySelector("a")?.getBoundingClientRect().top ?? -1,
					header?.querySelector("button")?.getBoundingClientRect().top ?? -2,
				];
			});
			expect(Math.abs((tops[0] ?? 0) - (tops[1] ?? 0))).toBeLessThan(30);
		}
	});
}

// ---------------------------------------------------------------------------
// 5.4 — the chooser's device-language suggestion; the dark-device default
// ---------------------------------------------------------------------------

test.describe("the chooser's device-language suggestion", () => {
	test("a German device sees 'Weiter auf Deutsch' and stays on /", async ({ browser }) => {
		const context = await browser.newContext({ locale: "de-DE" });
		const page = await context.newPage();
		const response = await page.goto("/");
		expect(response?.status()).toBe(200);
		const suggestion = page.getByRole("link", { name: "Weiter auf Deutsch →" });
		await expect(suggestion).toBeVisible();
		await expect(suggestion).toHaveAttribute("href", "/de");
		await expect(page.getByRole("link", { name: "Continue in English →" })).toBeHidden();
		expect(new URL(page.url()).pathname).toBe("/");
		await context.close();
	});

	test("a French device gets no suggestion, just the list", async ({ browser }) => {
		const context = await browser.newContext({ locale: "fr-FR" });
		const page = await context.newPage();
		await page.goto("/");
		await expect(page.getByRole("link", { name: /^English/ })).toBeVisible();
		await expect(page.getByRole("link", { name: "Weiter auf Deutsch →" })).toBeHidden();
		await expect(page.getByRole("link", { name: "Continue in English →" })).toBeHidden();
		await context.close();
	});

	test("without scripts there is no suggestion", async ({ browser }) => {
		const context = await browser.newContext({ locale: "de-DE", javaScriptEnabled: false });
		const page = await context.newPage();
		await page.goto("/");
		await expect(page.getByRole("link", { name: /^Deutsch/ })).toBeVisible();
		await expect(page.getByRole("link", { name: "Weiter auf Deutsch →" })).toBeHidden();
		await context.close();
	});

	test("a language address is never second-guessed", async ({ browser }) => {
		const context = await browser.newContext({ locale: "en-US" });
		const page = await context.newPage();
		const response = await page.goto("/de");
		expect(response?.status()).toBe(200);
		expect(new URL(page.url()).pathname).toBe("/de");
		await expect(page.locator("[data-suggest]")).toHaveCount(0);
		await context.close();
	});
});

test.describe("the dark-device default", () => {
	test.use({ colorScheme: "dark" });

	test("a dark device without a choice opens in bedtime mode at 14:00", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-01T14:00:00Z"));
		await page.goto("/en");
		await expect(html(page)).toHaveAttribute("data-bedtime", "on");
		await page.goto("/");
		await expect(html(page)).toHaveAttribute("data-bedtime", "on");
	});

	test("a stored daylight choice wins on a dark device", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-01T14:00:00Z"));
		await page.addInitScript(() => localStorage.setItem("fab:bedtime", "off"));
		await page.goto("/en");
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		await expect(html(page)).not.toHaveAttribute("data-bedtime", /.+/);
	});
});

test("a light device at 14:00 stays in daylight", async ({ page }) => {
	await page.clock.setFixedTime(new Date("2026-12-01T14:00:00Z"));
	await page.goto("/en");
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	await expect(html(page)).not.toHaveAttribute("data-bedtime", /.+/);
});
