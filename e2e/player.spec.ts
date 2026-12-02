/**
 * The bedtime player end to end (add-audio-player task 4.3), against the
 * OpenNext preview Worker with the seeded local database.
 *
 * Local audio reality (documented in .dev.vars): the free-chapter 302 points
 * at a same-origin placeholder that serves nothing. So EVERY test that plays
 * installs a page-scoped route that answers /api/stream/<assetId> with the
 * committed fixture MP3 (e2e/fixtures/tone-30s.mp3, 30 s, Range-aware) — the
 * stream endpoint's own contract (302/401/403/206) stays covered by
 * e2e/stream.spec.ts; this file only needs the player to behave.
 *
 * The 30 s fixture makes natural ends reachable: the autoplay and
 * end-of-episode tests seek near the end and let the real `ended` event fire.
 *
 * Seed fixtures (scripts/seed.ts):
 * - tale  /en/stories/seed-the-three-little-pigs          free, 12-min audio in D1
 *         (served here as the 30 s fixture via the route)
 * - book  /en/stories/seed-the-wonderful-wizard-of-oz     free_chapters 1 → ep2 PAID
 * - the bedtime book /en/stories/seed-the-sleepy-train    TWO free chapters — the
 *         autoplay happy path: 1 ends → 2 starts
 *
 * Gesture note: every test's first play is a real click (trusted gesture),
 * so the suite also runs under WebKit in the device matrix. The ONE
 * gestureless play — the automatic start after the autoplay navigation — is
 * Chromium-only (`--autoplay-policy=no-user-gesture-required`); its WebKit
 * counterpart is exactly the physical lock-screen check of runbook Phase 5.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const REPO_ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const FIXTURE_MP3 = readFileSync(join(REPO_ROOT, "e2e/fixtures/tone-30s.mp3"));

const TALE_PATH = "/en/stories/seed-the-three-little-pigs";
const BOOK_PATH = "/en/stories/seed-the-wonderful-wizard-of-oz";
const SLEEPY_PATH = "/en/stories/seed-the-sleepy-train";

// Chromium refuses play() without a user gesture, so Chromium launches with
// the policy relaxed (the autoplay handoff's post-navigation start is
// gestureless). Scoped to Chromium only: WebKit's MiniBrowser rejects
// Chromium flags outright (the launch itself crashes — seen in the device
// matrix), and WebKit plays gesture-initiated media without any flag (every
// other test's first play is a real click).
test.use({
	launchOptions: async ({ browserName }, use) => {
		await use(
			browserName === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] } : {},
		);
	},
});

type AudioState = { paused: boolean; current: number; duration: number };

async function audioState(page: Page): Promise<AudioState | null> {
	return page.evaluate(() => {
		const audio = document.querySelector("audio");
		return audio
			? { paused: audio.paused, current: audio.currentTime, duration: audio.duration }
			: null;
	});
}

/** Serve the fixture MP3 for every stream request of this page (Range-aware). */
async function installAudioRoute(page: Page): Promise<void> {
	await page.route("**/api/stream/**", async (route) => {
		const range = route.request().headers().range;
		const match = range ? /bytes=(\d+)-/.exec(range) : null;
		if (match?.[1]) {
			const start = Number(match[1]);
			const body = FIXTURE_MP3.subarray(start);
			await route.fulfill({
				status: 206,
				contentType: "audio/mpeg",
				headers: {
					"Content-Range": `bytes ${start}-${FIXTURE_MP3.length - 1}/${FIXTURE_MP3.length}`,
					"Accept-Ranges": "bytes",
				},
				body,
			});
			return;
		}
		await route.fulfill({
			status: 200,
			contentType: "audio/mpeg",
			headers: { "Accept-Ranges": "bytes" },
			body: FIXTURE_MP3,
		});
	});
}

async function pressPlay(page: Page): Promise<void> {
	await page.getByRole("button", { name: "Play", exact: true }).click();
	await expect
		.poll(async () => (await audioState(page))?.duration ?? 0, { timeout: 15_000 })
		.toBeGreaterThan(0);
}

/** Seek to a moment before the end so the real `ended` event fires shortly. */
async function seekNearEnd(page: Page, beforeEndS = 0.5): Promise<void> {
	const state = await audioState(page);
	expect(state?.duration ?? 0).toBeGreaterThan(1);
	await page.evaluate(
		(t) => {
			const audio = document.querySelector("audio");
			if (audio) {
				audio.currentTime = t;
			}
		},
		(state?.duration ?? 0) - beforeEndS,
	);
}

test.beforeEach(async ({ page }) => {
	await installAudioRoute(page);
});

// ---------------------------------------------------------------------------
// Custom controls, resume, sleep timer
// ---------------------------------------------------------------------------

test("the audio element fetches media in CORS mode", async ({ page }) => {
	await page.goto(TALE_PATH);
	// Without crossOrigin="anonymous" the Web Audio gain graph outputs
	// spec-mandated SILENCE for cross-origin media: on staging/production the
	// free stream redirects to the public bucket origin, so playback looked
	// alive (element playing, time advancing) but nothing was audible. Found
	// on the first real title (2026-11-27); the attribute is load-bearing.
	await expect(page.locator("audio")).toHaveAttribute("crossorigin", "anonymous");
});

test("playback runs through the custom controls", async ({ page }) => {
	await page.goto(TALE_PATH);
	await pressPlay(page);
	await expect.poll(async () => (await audioState(page))?.paused).toBe(false);
	// Time actually advances and the button exposes the playing state.
	await expect
		.poll(async () => (await audioState(page))?.current ?? 0, { timeout: 10_000 })
		.toBeGreaterThan(0.5);
	await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();

	await page.getByRole("button", { name: "Pause", exact: true }).click();
	await expect.poll(async () => (await audioState(page))?.paused).toBe(true);
});

test("an episode resumes from the device-local position after reload", async ({ page }) => {
	await page.goto(TALE_PATH);
	await pressPlay(page);
	// Listen a little, jump into the episode, then PAUSE — the pause is the
	// forced save (background saves are throttled).
	await page.evaluate(() => {
		const audio = document.querySelector("audio");
		if (audio) {
			audio.currentTime = 8;
		}
	});
	await page.getByRole("button", { name: "Pause", exact: true }).click();
	await expect.poll(async () => (await audioState(page))?.paused).toBe(true);

	await page.reload();
	// The saved position is visible before play (fix-site-review-findings
	// 4.3): the play control says "Resume" and the time reads "0:08 / …".
	await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
	await expect(page.getByTestId("player-time")).toContainText("0:08 /");
	await page.getByRole("button", { name: "Resume", exact: true }).click();
	// The stored position (8 s) is eligible: ≥5 s in, ≥15 s before the end.
	await expect
		.poll(async () => (await audioState(page))?.current ?? 0, { timeout: 10_000 })
		.toBeGreaterThan(5);
});

test("the skip controls move by 15 seconds and clamp at the start", async ({ page }) => {
	await page.goto(TALE_PATH);
	await pressPlay(page);
	await page.evaluate(() => {
		const audio = document.querySelector("audio");
		if (audio) {
			audio.currentTime = 5;
		}
	});
	await page.getByTestId("player-skip-forward").focus();
	await page.keyboard.press("Enter");
	await expect.poll(async () => (await audioState(page))?.current ?? 0).toBeGreaterThanOrEqual(19);
	await page.getByTestId("player-skip-back").click();
	await page.getByTestId("player-skip-back").click();
	// Two steps back from ~20 s clamp at the start, never negative.
	await expect.poll(async () => (await audioState(page))?.current ?? 99).toBeLessThan(5);
});

test("a sleep timer armed with a near-future deadline fades and stops", async ({ page }) => {
	await page.goto(TALE_PATH);
	await pressPlay(page);
	// Arm the timer the way the menu would, but with a near deadline, then
	// reload so the player RE-ARMS from the stored deadline (the continuity
	// path of the ADDED "Sleep timer continuity" requirement).
	await page.evaluate(() => {
		sessionStorage.setItem("fab:sleepDeadline", String(Date.now() + 2500));
		sessionStorage.setItem("fab:sleepChoice", "15");
	});
	await page.reload();
	await pressPlay(page);

	// The timer expires ~2.5 s after arming: playback stops, the stored
	// deadline is consumed, the menu shows the re-armed choice until then.
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 10_000 }).toBe(true);
	await page
		.evaluate(() => sessionStorage.getItem("fab:sleepDeadline"))
		.then((value) => {
			expect(value).toBeNull();
		});
});

test("the sleep menu drives the timer state (keyboard-operable select)", async ({ page }) => {
	await page.goto(TALE_PATH);
	await pressPlay(page);
	const sleep = page.getByRole("combobox", { name: "Sleep timer" });
	await sleep.selectOption({ label: "10 min" });
	await page
		.evaluate(() => sessionStorage.getItem("fab:sleepDeadline"))
		.then((value) => {
			expect(Number(value)).toBeGreaterThan(Date.now());
		});
	await sleep.selectOption({ label: "Off" });
	await page
		.evaluate(() => sessionStorage.getItem("fab:sleepDeadline"))
		.then((value) => {
			expect(value).toBeNull();
		});
});

// ---------------------------------------------------------------------------
// End-of-episode decision: stop-after, autoplay handoff, quiet stop
// ---------------------------------------------------------------------------

test("'Stop at the end' stops at the natural end and prevents navigation", async ({ page }) => {
	await page.goto(`${SLEEPY_PATH}/1`);
	await pressPlay(page);
	await page
		.getByRole("combobox", { name: "Sleep timer" })
		.selectOption({ label: "Stop at the end" });
	await seekNearEnd(page);
	// The episode finishes; episode 2 must NOT start.
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 15_000 }).toBe(true);
	await expect(page).toHaveURL(new RegExp(`${SLEEPY_PATH}/1$`));
	// The choice is one-shot: consumed at the end.
	await page
		.evaluate(() => sessionStorage.getItem("fab:stopAfter"))
		.then((value) => {
			expect(value).toBeNull();
		});
});

test("autoplay navigates to the next free episode and starts it from zero", async ({ page }) => {
	test.skip(
		page.context().browser()?.browserType().name() !== "chromium",
		"The gestureless play-after-navigation is the Chromium-provable half; WebKit's is the physical device checklist",
	);
	await page.goto(`${SLEEPY_PATH}/1`);
	await pressPlay(page);
	await seekNearEnd(page, 0.3);
	// Episode 1 ends → the handoff flag is set → episode 2 opens and its
	// player starts WITHOUT another gesture, from zero (no resume of the
	// finished episode's tail).
	await expect(page).toHaveURL(new RegExp(`${SLEEPY_PATH}/2$`), { timeout: 20_000 });
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 15_000 }).toBe(false);
	await expect
		.poll(async () => (await audioState(page))?.current ?? 1, { timeout: 10_000 })
		.toBeLessThan(1.5);
	await page
		.evaluate(() => sessionStorage.getItem("fab:autoplayNext"))
		.then((value) => {
			expect(value).toBeNull();
		});
});

test("a stream failure names the problem instead of staying silent", async ({ page }) => {
	// Registered AFTER the fixture route: the last handler wins, so every
	// stream request now fails hard. The player must say so (the re-critique's
	// P1 — a real failure must be distinguishable from a slow network), and
	// play stays available as the retry.
	await page.route("**/api/stream/**", (route) => route.fulfill({ status: 404, body: "missing" }));
	await page.goto(TALE_PATH);
	await page.getByRole("button", { name: "Play", exact: true }).click();
	// filter: Next injects its own role="alert" route announcer.
	await expect(page.getByRole("alert").filter({ hasText: "didn't load" })).toBeVisible({
		timeout: 15_000,
	});
});

test("a natural end at the paywall points at the locked episode instead of stopping silently", async ({
	page,
}) => {
	// Oz chapter 1 is free; chapter 2 is the paywall (free_chapters 1).
	await page.goto(`${BOOK_PATH}/1`);
	await pressPlay(page);
	await seekNearEnd(page, 0.3);
	// The real `ended` fires; there is no autoplay target (the next episode
	// is locked), so the player names the boundary and links to the episode
	// whose text stays free — the 2026-11-28 critique's P1.
	await expect(page.getByRole("status")).toContainText("part of the subscription", {
		timeout: 15_000,
	});
	await expect(page.getByRole("status").getByRole("link")).toHaveAttribute(
		"href",
		`${BOOK_PATH}/2`,
	);
});

test("a running sleep timer keeps its remaining time across the autoplay transition", async ({
	page,
}) => {
	test.skip(
		page.context().browser()?.browserType().name() !== "chromium",
		"The gestureless play-after-navigation is the Chromium-provable half; WebKit's is the physical device checklist",
	);
	await page.goto(`${SLEEPY_PATH}/1`);
	// Arm the timer the way the menu would, with a deadline that outlasts
	// episode 1's tail but expires DURING episode 2 — the ADDED "Sleep timer
	// continuity" scenario end to end: episode 1 finishes while the timer
	// runs, autoplay starts the next episode, the re-armed timer keeps its
	// remaining time, fades and stops there.
	await page.evaluate(() => {
		sessionStorage.setItem("fab:sleepDeadline", String(Date.now() + 9000));
		sessionStorage.setItem("fab:sleepChoice", "15");
	});
	await page.reload();
	await pressPlay(page);
	await seekNearEnd(page);

	// Autoplay opens episode 2 and starts it — the timer is not yet expired.
	await expect(page).toHaveURL(new RegExp(`${SLEEPY_PATH}/2$`), { timeout: 20_000 });
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 15_000 }).toBe(false);

	// The re-armed timer expires during episode 2: playback stops and the
	// stored deadline is consumed.
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 15_000 }).toBe(true);
	await page
		.evaluate(() => sessionStorage.getItem("fab:sleepDeadline"))
		.then((value) => {
			expect(value).toBeNull();
		});
});

test("a paid next episode stops quietly (Oz ep1 → paid ep2)", async ({ page }) => {
	await page.goto(`${BOOK_PATH}/1`);
	await pressPlay(page);
	await seekNearEnd(page);
	// Oz's free_chapters = 1: the next chapter is paid, so the player must
	// stop without navigating and without any error sound (quiet stop).
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 15_000 }).toBe(true);
	await expect(page).toHaveURL(new RegExp(`${BOOK_PATH}/1$`));
});

// ---------------------------------------------------------------------------
// Bedtime mode
// ---------------------------------------------------------------------------

test("bedtime mode persists across reload and toggles off", async ({ page }) => {
	// The toggle lives beside the player on the story pages.
	await page.goto(TALE_PATH);
	const html = page.locator("html");
	await expect(html).not.toHaveAttribute("data-bedtime", /.+/);

	await page.getByRole("button", { name: "Bedtime mode" }).click();
	await expect(html).toHaveAttribute("data-bedtime", "on");

	await page.reload();
	await expect(html).toHaveAttribute("data-bedtime", "on");

	// The label reflects the state; clicking again clears it (and stores off).
	// The accessible name stays "Bedtime mode" (the aria-label); the state is
	// exposed via aria-pressed.
	await page.getByRole("button", { name: "Bedtime mode", pressed: true }).click();
	await expect(html).not.toHaveAttribute("data-bedtime", /.+/);
	await page
		.evaluate(() => localStorage.getItem("fab:bedtime"))
		.then((value) => {
			expect(value).toBe("off");
		});
});

// ---------------------------------------------------------------------------
// Keyboard operation of the custom controls
// ---------------------------------------------------------------------------

test("the custom controls operate from the keyboard", async ({ page }) => {
	await page.goto(TALE_PATH);
	const play = page.getByRole("button", { name: "Play", exact: true });
	await play.focus();
	await page.keyboard.press("Enter");
	await expect.poll(async () => (await audioState(page))?.paused, { timeout: 15_000 }).toBe(false);

	// Space toggles the focused play/pause button.
	await page.keyboard.press("Space");
	await expect.poll(async () => (await audioState(page))?.paused).toBe(true);

	// The seek bar: arrow keys move the position (native range behaviour).
	const slider = page.getByRole("slider", { name: "Seek" });
	await slider.focus();
	const before = (await audioState(page))?.current ?? 0;
	await page.keyboard.press("ArrowRight");
	await page.waitForTimeout(150);
	const after = (await audioState(page))?.current ?? 0;
	expect(after).toBeGreaterThan(before);

	// The accessible state: the slider exposes the position as its value text
	// in the player's m:ss format.
	const minutes = Math.floor(after / 60);
	const seconds = Math.floor(after % 60);
	const positionLabel = `${minutes}:${String(seconds).padStart(2, "0")}`;
	await expect(slider).toHaveAttribute("aria-valuetext", new RegExp(`^${positionLabel} of`));
});

// ---------------------------------------------------------------------------
// Listening analytics: the /api/listen beacons (add-listen-tracking task 4.2)
// ---------------------------------------------------------------------------

test("playing an episode reports start, milestones and completion to /api/listen", async ({
	page,
}) => {
	const beacons: Array<{ url: string; body: string }> = [];
	page.on("request", (request) => {
		if (request.method() === "POST" && request.url().endsWith("/api/listen")) {
			beacons.push({ url: request.url(), body: request.postData() ?? "" });
		}
	});

	await page.goto(TALE_PATH);
	await pressPlay(page);
	await seekNearEnd(page);
	// The episode finishes; the completed flush is sent synchronously in the
	// ended handler — no navigation follows (a tale has no next episode), so
	// the beacon must arrive while the page is still open.
	await expect
		.poll(() => beacons.some((beacon) => beacon.body.includes('"completed"')), { timeout: 15_000 })
		.toBe(true);

	const events = beacons.flatMap(
		(beacon) =>
			(
				JSON.parse(beacon.body) as {
					events: Array<{
						sessionId: string;
						chapterI18nId: string;
						type: string;
						seconds: number;
					}>;
				}
			).events,
	);
	// The full milestone path of one played episode (the baseline's
	// "Episode played to the end" scenario): start, 25/50/75%, completed —
	// in order, all for this chapter, all with bounded delta seconds.
	expect(events.map((event) => event.type)).toEqual([
		"started",
		"pct25",
		"pct50",
		"pct75",
		"completed",
	]);
	expect(events.every((event) => event.chapterI18nId === "01M8C3360VNTYZMJPQSMEDK0JX")).toBe(true);
	expect(events.every((event) => Number.isInteger(event.seconds) && event.seconds >= 0)).toBe(true);
	// Anonymity: one per-page-load session id across the batch (a UUID, held
	// in memory only — nothing about the visitor persists).
	const sessionIds = new Set(events.map((event) => event.sessionId));
	expect(sessionIds.size).toBe(1);
	expect(events[0].sessionId).toMatch(/^[0-9a-f-]{36}$/);
});

// ---------------------------------------------------------------------------
// Installable shell: manifest and icons served
// ---------------------------------------------------------------------------

test("the manifest and the icon set are served", async ({ request }) => {
	const manifest = await request.get("/manifest.webmanifest");
	expect(manifest.status()).toBe(200);
	const body = (await manifest.json()) as {
		name: string;
		short_name: string;
		start_url: string;
		display: string;
		icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
	};
	expect(body.name).toContain("Fabaluna");
	expect(body.start_url).toBe("/");
	expect(body.display).toBe("standalone");
	expect(body.icons).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ src: "/icon-192.png", sizes: "192x192" }),
			expect.objectContaining({ src: "/icon-512.png", sizes: "512x512" }),
			expect.objectContaining({ src: "/icon-maskable-512.png", purpose: "maskable" }),
		]),
	);

	for (const icon of ["/icon-192.png", "/icon-512.png", "/icon-maskable-512.png"]) {
		const response = await request.get(icon);
		expect(response.status()).toBe(200);
		expect(response.headers()["content-type"]).toContain("image/png");
	}
	const apple = await request.get("/apple-touch-icon.png");
	expect(apple.status()).toBe(200);
});

test("the root layout links the apple-touch-icon and theme color", async ({ page }) => {
	await page.goto("/en");
	await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
		"href",
		"/apple-touch-icon.png",
	);
	await expect(page.locator('meta[name="theme-color"]')).toBeAttached();
});
