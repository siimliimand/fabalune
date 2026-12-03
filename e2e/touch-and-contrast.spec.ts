import { expect, test } from "@playwright/test";

/**
 * accessibility spec (fix-design-review-findings 5.6): at phone width every
 * link and control outside story prose has a 44×44 px activation area, or sits
 * so that a 44 px circle on it overlaps no other target; and the rendered
 * colour of the AI-narration label in bedtime mode is >= 4.5:1.
 */

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const TARGETS = "a[href], button, summary, select, input:not([type=hidden]):not([type=range])";

type Box = { name: string; x: number; y: number; w: number; h: number };

async function undersized(page: import("@playwright/test").Page): Promise<string[]> {
	return page.evaluate((selector) => {
		// Story prose is exempt (accessibility spec): skip links inside the text of the story.
		const exempt = (el: Element) => el.closest("[data-prose], .story-prose") !== null;
		const boxes: Box[] = [];
		for (const el of Array.from(document.querySelectorAll(selector))) {
			if (exempt(el)) continue;
			// A card's title link stretches an ::after overlay over the whole card, so its
			// activation area is the card, not the text box.
			if (getComputedStyle(el, "::after").position === "absolute") continue;
			const r = el.getBoundingClientRect();
			if (r.width === 0 || r.height === 0) continue;
			boxes.push({
				name: `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30)}"`,
				x: r.x + r.width / 2,
				y: r.y + r.height / 2,
				w: r.width,
				h: r.height,
			});
		}
		const bad: string[] = [];
		for (const b of boxes) {
			if (b.w >= 43.5 && b.h >= 43.5) continue;
			// Spacing rule: no other target's centre within a 44 px circle's reach.
			const nearest = Math.min(
				...boxes.filter((o) => o !== b).map((o) => Math.hypot(o.x - b.x, o.y - b.y)),
			);
			if (b.h < 43.5 || nearest < 44) {
				bad.push(
					`${b.name} ${Math.round(b.w)}×${Math.round(b.h)} (nearest target ${Math.round(nearest)}px)`,
				);
			}
		}
		return bad;
	}, TARGETS);
}

for (const path of [
	"/",
	"/en",
	"/en/stories",
	"/en/stories/seed-the-three-little-pigs",
	"/de",
	"/en/about",
	"/en/signin",
	"/en/account",
	// Book, episode and locked-episode pages (seeded staging/e2e books).
	"/en/stories/seed-the-secret-garden",
	"/en/stories/seed-the-secret-garden/1",
	"/en/stories/seed-the-secret-garden/2",
]) {
	test(`${path}: targets are at least 44 px or well spaced`, async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem("fab:bedtime", "off"));
		await page.goto(path);
		// The heart resolves client-side; let it settle so it is measured.
		await page.waitForTimeout(500);
		expect(await undersized(page)).toEqual([]);
	});
}

test("the AI-narration label is at least 4.5:1 in bedtime", async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem("fab:bedtime", "on"));
	await page.goto("/en/stories/seed-the-three-little-pigs");
	await bedtimeLabelRatioAtLeast(page, 4.5);
});

// The chooser with the front-door illustration (refine-chooser-front-door
// task 5.4): the bedtime remap must hold there too, picture included. The
// chooser has no AboutBlock, so the label measured is the footer's
// AI-narration disclosure line.
test("the AI-narration label is at least 4.5:1 in bedtime on the chooser", async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem("fab:bedtime", "on"));
	await page.goto("/");
	await expect(page.locator("html")).toHaveAttribute("data-bedtime", "on");
	await bedtimeLabelRatioAtLeast(page, 4.5, '[data-testid="footer-disclosure"]');
});

/** The rendered contrast of the disclosure element on the current page. */
async function bedtimeLabelRatioAtLeast(
	page: import("@playwright/test").Page,
	minimum: number,
	selector = '[data-testid="disclosure"]',
): Promise<void> {
	const ratio = await page.evaluate((sel) => {
		const el = document.querySelector(sel);
		if (!el) throw new Error(`no disclosure: ${sel}`);
		const parse = (c: string) => (c.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
		const lum = (rgb: number[]) => {
			const [r, g, b] = rgb.map((v) => {
				const c = (v ?? 0) / 255;
				return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
		};
		let bg = el as Element | null;
		let back = [0, 0, 0, 0];
		while (bg && back[3] === 0) {
			const m = getComputedStyle(bg).backgroundColor.match(/[\d.]+/g);
			back = m ? m.map(Number) : [0, 0, 0, 0];
			if (back.length === 3) back.push(1);
			bg = bg.parentElement;
		}
		const fg = parse(getComputedStyle(el).color);
		const [hi, lo] = [lum(fg), lum(back.slice(0, 3))].sort((a, b) => b - a);
		return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
	}, selector);
	expect(ratio).toBeGreaterThanOrEqual(minimum);
}
