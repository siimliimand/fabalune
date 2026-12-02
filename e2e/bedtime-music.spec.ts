/**
 * Bedtime music after the story (add-audio-bookends, owner decision
 * 2026-12-02), against the OpenNext preview Worker with the seeded local
 * database.
 *
 * Fixture seam: the player learns the shared track from GET
 * /api/bedtime-music. Each test answers that request itself (page.route) —
 * a same-origin fixture URL served with the committed 30 s MP3, or
 * `{ track: null }` — so the suite does not depend on what
 * src/lib/player/bedtime-music.json holds and needs nothing uploaded. The
 * stories' own audio is the 30 s fixture as in every playing suite
 * (e2e/audio-fixture.ts).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { audioState, installAudioRoute } from "./audio-fixture";

const REPO_ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const FIXTURE_MP3 = readFileSync(join(REPO_ROOT, "e2e/fixtures/tone-30s.mp3"));

const TALE_PATH = "/en/stories/seed-the-three-little-pigs";
const BOOK_PATH = "/en/stories/seed-the-wonderful-wizard-of-oz";
const SLEEPY_PATH = "/en/stories/seed-the-sleepy-train";
const MUSIC_PATH = "/e2e-fixture/bedtime-music.mp3";

test.use({
	launchOptions: async ({ browserName }, use) => {
		await use(
			browserName === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] } : {},
		);
	},
});

/** Answer the track endpoint: a fixture track (default) or none. */
async function installMusic(page: Page, track: "fixture" | null = "fixture"): Promise<void> {
	await page.route("**/api/bedtime-music", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ track: track === null ? null : { url: MUSIC_PATH, version: 1 } }),
		}),
	);
	await page.route(`**${MUSIC_PATH}`, async (route) => {
		const range = route.request().headers().range;
		const match = range ? /bytes=(\d+)-/.exec(range) : null;
		const start = match?.[1] ? Number(match[1]) : 0;
		await route.fulfill({
			status: match ? 206 : 200,
			contentType: "audio/mpeg",
			headers: {
				"Accept-Ranges": "bytes",
				...(match
					? { "Content-Range": `bytes ${start}-${FIXTURE_MP3.length - 1}/${FIXTURE_MP3.length}` }
					: {}),
			},
			body: FIXTURE_MP3.subarray(start),
		});
	});
}

async function elementSrc(page: Page): Promise<{ src: string; loop: boolean } | null> {
	return page.evaluate(() => {
		const audio = document.querySelector("audio");
		return audio ? { src: audio.currentSrc || audio.src, loop: audio.loop } : null;
	});
}

async function playToEnd(page: Page): Promise<void> {
	await page.getByRole("button", { name: "Play", exact: true }).click();
	await expect
		.poll(async () => (await audioState(page))?.duration ?? 0, { timeout: 15_000 })
		.toBeGreaterThan(1);
	await page.evaluate(() => {
		const audio = document.querySelector("audio");
		if (audio) {
			audio.currentTime = audio.duration - 0.5;
		}
	});
}

test.beforeEach(async ({ page }) => {
	await installAudioRoute(page);
});

test("a tale's end starts the bedtime music on the same element, with Stop music", async ({
	page,
}) => {
	const beacons: string[] = [];
	page.on("request", (request) => {
		if (request.method() === "POST" && request.url().endsWith("/api/listen")) {
			beacons.push(request.postData() ?? "");
		}
	});
	await installMusic(page);
	await page.goto(TALE_PATH);
	await expect(page.getByLabel("Music after the story")).toHaveValue("10"); // the default
	await playToEnd(page);

	await expect(page.getByTestId("player-goodnight")).toHaveText("The end. Good night.", {
		timeout: 15_000,
	});
	await expect.poll(async () => (await elementSrc(page))?.src ?? "").toContain(MUSIC_PATH);
	expect((await elementSrc(page))?.loop).toBe(true);
	expect(await page.locator("audio").count()).toBe(1);
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 10_000 }).toBe(false);
	// The story's completion went out before the swap — exactly once.
	await expect.poll(() => beacons.some((body) => body.includes('"completed"'))).toBe(true);

	const stopMusic = page.getByRole("button", { name: "Stop music" });
	await expect(stopMusic).toBeVisible();
	await stopMusic.click();
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 5_000 }).toBe(true);
	await expect(page.getByTestId("player-goodnight")).toHaveText("The end. Good night.");
	await expect(page.getByRole("button", { name: "Stop music" })).toHaveCount(0);
	expect(beacons.join("").match(/"completed"/g)?.length).toBe(1);
});

test("Listen again during the music plays the story from the top", async ({ page }) => {
	await installMusic(page);
	await page.goto(TALE_PATH);
	await playToEnd(page);
	await expect(page.getByRole("button", { name: "Stop music" })).toBeVisible({ timeout: 15_000 });
	await page.getByRole("button", { name: "Listen again" }).click();
	await expect(page.getByTestId("player-goodnight")).toHaveText("");
	await expect.poll(async () => (await elementSrc(page))?.src ?? "").toContain("/api/stream/");
	expect((await elementSrc(page))?.loop).toBe(false);
	await expect.poll(async () => (await audioState(page))?.paused).toBe(false);
	expect((await audioState(page))?.current ?? 99).toBeLessThan(5);
});

test("Off: the tale ends in silence, and the choice is remembered on the device", async ({
	page,
}) => {
	await installMusic(page);
	await page.goto(TALE_PATH);
	await page.getByLabel("Music after the story").selectOption({ label: "Off" });
	await page.reload();
	await expect(page.getByLabel("Music after the story")).toHaveValue("off");
	await playToEnd(page);
	await expect(page.getByTestId("player-goodnight")).toHaveText("The end. Good night.", {
		timeout: 15_000,
	});
	await page.waitForTimeout(500);
	expect((await audioState(page))?.paused).toBe(true);
	expect((await elementSrc(page))?.src).toContain("/api/stream/");
	await expect(page.getByRole("button", { name: "Stop music" })).toHaveCount(0);
});

test("a book episode that stops at the paywall plays the music", async ({ page }) => {
	await installMusic(page);
	await page.goto(`${BOOK_PATH}/1`);
	await playToEnd(page);
	await expect(page.getByRole("status")).toContainText("part of the subscription", {
		timeout: 15_000,
	});
	await expect.poll(async () => (await elementSrc(page))?.src ?? "").toContain(MUSIC_PATH);
	await expect(page.getByTestId("player-goodnight")).toHaveText("Bedtime music");
	await expect(page.getByRole("button", { name: "Stop music" })).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`${BOOK_PATH}/1$`));
});

test("autoplay to the next episode never plays the music", async ({ page }) => {
	test.skip(
		page.context().browser()?.browserType().name() !== "chromium",
		"The gestureless play-after-navigation is the Chromium-provable half",
	);
	let musicRequests = 0;
	await installMusic(page);
	page.on("request", (request) => {
		if (request.url().includes(MUSIC_PATH)) {
			musicRequests += 1;
		}
	});
	await page.goto(`${SLEEPY_PATH}/1`);
	await playToEnd(page);
	await expect(page).toHaveURL(new RegExp(`${SLEEPY_PATH}/2$`), { timeout: 20_000 });
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 15_000 }).toBe(false);
	expect((await elementSrc(page))?.src).toContain("/api/stream/");
	expect(musicRequests).toBe(0);
});

test("no track configured: no control and no music", async ({ page }) => {
	await installMusic(page, null);
	await page.goto(TALE_PATH);
	await expect(page.getByRole("combobox", { name: "Sleep timer" })).toBeVisible();
	await expect(page.getByLabel("Music after the story")).toHaveCount(0);
	await playToEnd(page);
	await expect(page.getByTestId("player-goodnight")).toHaveText("The end. Good night.", {
		timeout: 15_000,
	});
	expect((await audioState(page))?.paused).toBe(true);
	expect((await elementSrc(page))?.src).toContain("/api/stream/");
	await expect(page.getByRole("button", { name: "Stop music" })).toHaveCount(0);
});

test("the real endpoint answers the committed track description", async ({ request }) => {
	const response = await request.get("/api/bedtime-music");
	expect(response.status()).toBe(200);
	const body = (await response.json()) as { track: unknown };
	expect(body).toHaveProperty("track");
});
