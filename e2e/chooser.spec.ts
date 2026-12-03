import { expect, test } from "@playwright/test";

/**
 * The language chooser's front-door shape (refine-chooser-front-door
 * tasks 5.2, localization spec "Language chooser"): the illustration loads
 * with a text alternative and dims at bedtime; the wordmark stays the
 * page's h1 while hidden visually; the "how a story is made" section
 * follows the language list; and on a phone-sized viewport the first
 * language row is reachable without scrolling (design decision 2's budget,
 * made a test).
 */

test("the illustration loads eagerly with a non-empty alt", async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem("fab:bedtime", "off"));
	await page.goto("/");
	const img = page.locator("main img");
	await expect(img).toHaveAttribute("alt", /./);
	await expect(img).toHaveAttribute("loading", "eager");
	// The file exists and decodes (naturalWidth > 0).
	expect(
		await img.evaluate((el) => (el instanceof HTMLImageElement ? el.naturalWidth : 0)),
	).toBeGreaterThan(0);
});

test("the illustration is dimmed when bedtime is on", async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem("fab:bedtime", "on"));
	await page.goto("/");
	await expect(page.locator("html")).toHaveAttribute("data-bedtime", "on");
	const filter = await page.locator("main img").evaluate((el) => getComputedStyle(el).filter);
	expect(filter).toContain("brightness");
	expect(filter).toContain("saturate");
});

test("the h1 is the site name, hidden visually", async ({ page }) => {
	await page.goto("/");
	const h1 = page.locator("h1");
	await expect(h1).toHaveText("Fabaluna");
	// sr-only: in the accessibility tree but clipped out of the visual page
	// (a 1×1 px box) — Playwright's toBeHidden counts that box as visible,
	// so the visual hiddenness is asserted by size.
	const box = await h1.boundingBox();
	expect(box?.width ?? 0).toBeLessThanOrEqual(1);
	expect(box?.height ?? 0).toBeLessThanOrEqual(1);
});

test("the how-made section follows the language list and links the policy", async ({ page }) => {
	await page.goto("/");
	const order = await page.evaluate(() => {
		const nav = document.querySelector('nav[aria-labelledby="chooser-heading"]');
		const section = document.querySelector('section[aria-labelledby="how-made-heading"]');
		if (!nav || !section) {
			return "missing";
		}
		// Node.DOCUMENT_POSITION_FOLLOWING: the section comes after the nav.
		return nav.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING ? "ok" : "wrong";
	});
	expect(order).toBe("ok");
	await expect(page.locator('section a[href="/en/editorial-policy"]')).toBeVisible();
});

test.describe("phone", () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

	test("on a phone the first language row is in the viewport without scrolling", async ({
		page,
	}) => {
		await page.addInitScript(() => localStorage.setItem("fab:bedtime", "off"));
		await page.goto("/");
		const inside = await page.evaluate(() => {
			const first = document.querySelector('nav[aria-labelledby="chooser-heading"] li a');
			if (!first) {
				return false;
			}
			const rect = first.getBoundingClientRect();
			return rect.top >= 0 && rect.bottom <= window.innerHeight;
		});
		expect(inside).toBe(true);
	});
});
