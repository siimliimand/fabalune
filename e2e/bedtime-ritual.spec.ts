/**
 * refine-bedtime-ritual end to end (tasks 7.2–7.4), against the OpenNext
 * preview Worker with the seeded local database.
 *
 * Seed facts used here (scripts/seed.ts): the only published English TALE is
 * seed-the-three-little-pigs, so it is tonight's story every day; its ready
 * master lasts 720 s (12 min) against a 4-minute estimate — the displayed
 * length must follow the narration. Playback routes the stream to the 30 s
 * fixture (e2e/audio-fixture.ts), so natural ends are reachable.
 *
 * Clock: the suite default is local noon (e2e/daytime-timezone.ts). The
 * evening-default tests pin the zone to UTC and FIX the clock.
 */
import { expect, type Page, test } from "@playwright/test";
import { audioState, installAudioRoute } from "./audio-fixture";

const TALE_PATH = "/en/stories/seed-the-three-little-pigs";
const BOOK_PATH = "/en/stories/seed-the-wonderful-wizard-of-oz";

const html = (page: Page) => page.locator("html");

/** Pre-store a bedtime choice before any page script runs. */
async function storeChoice(page: Page, value: "on" | "off"): Promise<void> {
	await page.addInitScript((stored) => {
		localStorage.setItem("fab:bedtime", stored);
	}, value);
}

/** Record every change of <html data-bedtime> from the first parse on. */
async function recordBedtimeFlips(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const flips: Array<string | null> = [];
		(window as unknown as { __bedtimeFlips: typeof flips }).__bedtimeFlips = flips;
		// Init scripts run before <html> exists: observe the document subtree
		// and keep only changes on the root element.
		new MutationObserver((records) => {
			for (const record of records) {
				if (record.target === document.documentElement) {
					flips.push(document.documentElement.getAttribute("data-bedtime"));
				}
			}
		}).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-bedtime"] });
	});
}

// ---------------------------------------------------------------------------
// 7.2 — the header control on every page type
// ---------------------------------------------------------------------------

test("the bedtime control is in the header of every public page type", async ({ page }) => {
	for (const path of [
		"/",
		"/en",
		"/en/stories",
		BOOK_PATH,
		"/en/collections/seed-brothers-grimm",
		"/en/about",
	]) {
		await page.goto(path);
		await expect(page.getByRole("button", { name: "Bedtime mode" }), path).toHaveCount(1);
	}
});

test("bedtime can be switched on from the home page and is remembered", async ({ page }) => {
	await page.goto("/en");
	await expect(html(page)).not.toHaveAttribute("data-bedtime", /.+/);
	await page.getByRole("button", { name: "Bedtime mode", pressed: false }).click();
	await expect(html(page)).toHaveAttribute("data-bedtime", "on");
	await page.goto("/en/stories");
	await expect(html(page)).toHaveAttribute("data-bedtime", "on");
	await expect(page.getByRole("button", { name: "Bedtime mode", pressed: true })).toBeVisible();
});

// ---------------------------------------------------------------------------
// 7.2 — the evening default (player "Bedtime preference remembered")
// ---------------------------------------------------------------------------

test.describe("the evening default", () => {
	test.use({ timezoneId: "UTC" });

	test("20:30 without a choice → bedtime from first paint, never flipped", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-01T20:30:00Z"));
		await recordBedtimeFlips(page);
		await page.goto("/en");
		await expect(html(page)).toHaveAttribute("data-bedtime", "on");
		// Set exactly once by the pre-paint bootstrap — no light→dark flip
		// after hydration, and nothing removed it again.
		const flips = await page.evaluate(
			() => (window as unknown as { __bedtimeFlips: Array<string | null> }).__bedtimeFlips,
		);
		expect(flips).toEqual(["on"]);
		// The chooser (outside the [lang] tree) follows the same rule.
		await page.goto("/");
		await expect(html(page)).toHaveAttribute("data-bedtime", "on");
	});

	test("14:00 without a choice → daylight", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-01T14:00:00Z"));
		await page.goto("/en");
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		await expect(html(page)).not.toHaveAttribute("data-bedtime", /.+/);
	});

	test("a stored daylight choice wins at 21:00", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-01T21:00:00Z"));
		await storeChoice(page, "off");
		await page.goto("/en");
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		await expect(html(page)).not.toHaveAttribute("data-bedtime", /.+/);
	});

	test("a stored bedtime choice wins at 14:00", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-01T14:00:00Z"));
		await storeChoice(page, "on");
		await page.goto("/en");
		await expect(html(page)).toHaveAttribute("data-bedtime", "on");
	});

	test("switching off in the evening is remembered as daylight", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-01T21:00:00Z"));
		await page.goto("/en");
		await page.getByRole("button", { name: "Bedtime mode", pressed: true }).click();
		await expect(html(page)).not.toHaveAttribute("data-bedtime", /.+/);
		expect(await page.evaluate(() => localStorage.getItem("fab:bedtime"))).toBe("off");
		await page.reload();
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		await expect(html(page)).not.toHaveAttribute("data-bedtime", /.+/);
	});
});

// ---------------------------------------------------------------------------
// 7.3 — tonight's story plays in place; known length; good-night close
// ---------------------------------------------------------------------------

test("tonight's tale plays on the home page without navigating", async ({ page }) => {
	let streamRequests = 0;
	await installAudioRoute(page, () => {
		streamRequests += 1;
	});
	await page.goto("/en");
	const card = page.locator(".tonight-card");
	// At rest: the known length (720 s), and text first — nothing fetched.
	await expect(card.getByTestId("player-time")).toHaveText("12:00");
	await expect(card.getByText("~12 min")).toBeVisible();
	expect(streamRequests).toBe(0);

	await card.getByRole("button", { name: "Play", exact: true }).click();
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 15_000 }).toBe(false);
	await expect(page).toHaveURL(/\/en$/);
	expect(streamRequests).toBeGreaterThan(0);
});

test("a tale's natural end shows the good-night close and keeps focus", async ({ page }) => {
	await installAudioRoute(page);
	await page.goto(TALE_PATH);
	await page.getByRole("button", { name: "Play", exact: true }).click();
	await expect
		.poll(async () => (await audioState(page))?.duration ?? 0, { timeout: 15_000 })
		.toBeGreaterThan(1);
	const scrollBefore = await page.evaluate(() => window.scrollY);
	await page.evaluate(() => {
		const audio = document.querySelector("audio");
		if (audio) {
			audio.currentTime = audio.duration - 0.5;
		}
	});
	await expect(page.getByTestId("player-goodnight")).toHaveText("The end. Good night.", {
		timeout: 10_000,
	});
	// Focus never moved: the button that was pressed is now "Listen again".
	const replay = page.getByRole("button", { name: "Listen again" });
	await expect(replay).toBeFocused();
	expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
	expect((await audioState(page))?.paused).toBe(true);

	// Replay starts from the top and clears the close.
	await replay.click();
	await expect.poll(async () => (await audioState(page))?.paused).toBe(false);
	await expect(page.getByTestId("player-goodnight")).toHaveText("");
	expect((await audioState(page))?.current ?? 99).toBeLessThan(5);
});

test("a sleep-timer stop pauses without the good-night close", async ({ page }) => {
	await installAudioRoute(page);
	await page.goto(TALE_PATH);
	await page.evaluate(() => {
		sessionStorage.setItem("fab:sleepDeadline", String(Date.now() + 2500));
		sessionStorage.setItem("fab:sleepChoice", "15");
	});
	await page.reload();
	await page.getByRole("button", { name: "Play", exact: true }).click();
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 10_000 }).toBe(true);
	await expect(page.getByTestId("player-goodnight")).toHaveText("");
	await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
});

// ---------------------------------------------------------------------------
// 7.4 — lengths and copy
// ---------------------------------------------------------------------------

test("lengths follow the narration on the tale page and the book overview", async ({ page }) => {
	await page.goto(TALE_PATH);
	await expect(page.getByText("~12 min · Tale").first()).toBeVisible();
	await page.goto(BOOK_PATH);
	// Three 12-minute masters: 36 total, each chapter 12.
	await expect(page.getByText("~36 min · Book").first()).toBeVisible();
	await expect(page.getByRole("link", { name: "Start with chapter 1 · Free" })).toHaveAttribute(
		"href",
		`${BOOK_PATH}/1`,
	);
});

test("the locked panel's sign-in looks like a link", async ({ page }) => {
	await page.goto(`${BOOK_PATH}/2`);
	const signIn = page.getByRole("complementary").getByRole("link", { name: "Sign in" });
	await expect(signIn).toBeVisible();
	expect(
		await signIn.evaluate((element) => getComputedStyle(element).textDecorationLine),
	).toContain("underline");
});

test.describe("phone-width catalog", () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test("the filters collapse behind one disclosure", async ({ page }) => {
		await page.goto("/en/stories");
		const toggle = page.getByRole("button", { name: "Filter", exact: true });
		await expect(toggle).toHaveAttribute("aria-expanded", "false");
		await expect(page.getByLabel("Listening length")).toBeHidden();
		await toggle.click();
		await expect(page.getByLabel("Listening length")).toBeVisible();
		await page.getByLabel("Listening length").selectOption({ label: "Under 6 min" });
		await expect(page.getByRole("button", { name: "Filter (1)" })).toBeVisible();
	});
});
