import { expect, test } from "@playwright/test";

/**
 * fix-design-review-findings: page language (localization spec "Page language
 * declared"), localized not-found pages ("Localized not-found page") and
 * bedtime on error pages / browser colour (player spec "Bedtime mode").
 */

const BEDTIME_BG = "rgb(20, 17, 13)";

test.describe("page language", () => {
	for (const [path, lang] of [
		["/", "en"],
		["/en", "en"],
		["/de", "de"],
		["/de/geschichten", "de"],
		["/de/ueber-uns", "de"],
	] as const) {
		test(`${path} declares ${lang} in the server-rendered HTML`, async ({ request }) => {
			const response = await request.get(path);
			expect(response.status()).toBe(200);
			expect(await response.text()).toMatch(new RegExp(`<html[^>]*\\blang="${lang}"`));
		});
	}

	test("the chooser's language rows each carry their own lang", async ({ page }) => {
		await page.goto("/");
		await expect(page.locator('nav[aria-labelledby="chooser-heading"] a[lang="de"]')).toBeVisible();
		await expect(page.locator('nav[aria-labelledby="chooser-heading"] a[lang="en"]')).toBeVisible();
	});
});

test.describe("not-found pages", () => {
	test.beforeEach(async ({ context }) => {
		await context.addInitScript(() => {
			try {
				localStorage.setItem("fab:bedtime", "on");
			} catch {
				// storage unavailable: the test fails on the bedtime assertion
			}
		});
	});

	test("an unknown story in German answers 404 in German, inside the site chrome", async ({
		page,
	}) => {
		const response = await page.goto("/de/geschichten/gibt-es-nicht");
		expect(response?.status()).toBe(404);
		await expect(page.getByRole("heading", { name: "Diese Seite existiert nicht" })).toBeVisible();
		await expect(page.getByRole("link", { name: "Start", exact: true })).toHaveAttribute(
			"href",
			"/de",
		);
		await expect(page.getByRole("link", { name: "Zurück zu den Geschichten" })).toHaveAttribute(
			"href",
			"/de/geschichten",
		);
		// The language's header is there (language switcher + bedtime control).
		await expect(page.getByTestId("bedtime-toggle")).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("lang", "de");
	});

	test("bedtime applies to the not-found page with no light page, and the browser colour follows", async ({
		page,
	}) => {
		await page.goto("/de/geschichten/gibt-es-nicht");
		await expect(page.locator("html")).toHaveAttribute("data-bedtime", "on");
		await expect(page.locator("body")).toHaveCSS("background-color", BEDTIME_BG);
		await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#14110d");
	});

	test("an address outside every language answers 404 with a way back to the chooser", async ({
		page,
	}) => {
		const response = await page.goto("/xx/whatever");
		expect(response?.status()).toBe(404);
		await expect(page.getByRole("heading", { name: "This page does not exist" })).toBeVisible();
		await expect(page.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/en");
		await expect(page.locator("html")).toHaveAttribute("data-bedtime", "on");
		await expect(page.locator("body")).toHaveCSS("background-color", BEDTIME_BG);
	});

	test("an address matching no route answers 404 linking to the language chooser, in bedtime", async ({
		page,
	}) => {
		const response = await page.goto("/a/b/c/d/e/f");
		expect(response?.status()).toBe(404);
		await expect(page.getByRole("link", { name: /choose a language/i })).toHaveAttribute(
			"href",
			"/",
		);
		await expect(page.locator("body")).toHaveCSS("background-color", BEDTIME_BG);
		await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#14110d");
	});

	test("not-found responses are not indexable", async ({ request }) => {
		for (const path of ["/de/geschichten/gibt-es-nicht", "/xx/whatever", "/a/b/c/d/e/f"]) {
			const response = await request.get(path);
			expect(response.status()).toBe(404);
			expect(await response.text()).toMatch(/<meta name="robots" content="noindex/);
		}
	});
});

test("the browser colour is white in daylight and bedtime-dark when bedtime is chosen", async ({
	page,
}) => {
	await page.addInitScript(() => localStorage.setItem("fab:bedtime", "off"));
	await page.goto("/en");
	await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#ffffff");
	await page.getByTestId("bedtime-toggle").click();
	await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#14110d");
	await page.getByTestId("bedtime-toggle").click();
	await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#ffffff");
});

test("the sign-in check widget renders dark in bedtime and light in daylight", async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem("fab:bedtime", "on"));
	await page.goto("/en/signin");
	const widget = page.locator(".cf-turnstile");
	test.skip((await widget.count()) === 0, "no Turnstile site key configured in this build");
	await expect(widget).toHaveAttribute("data-theme", "dark");
	await page.addInitScript(() => localStorage.setItem("fab:bedtime", "off"));
	await page.reload();
	await expect(page.locator(".cf-turnstile")).toHaveAttribute("data-theme", "light");
});
