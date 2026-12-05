/**
 * The home page's voice sample end to end (add-voice-sample task 4.6),
 * against the OpenNext preview Worker with the seeded local database.
 *
 * The seed (scripts/seed.ts) carries ONE live en sample — cut in name from
 * the pigs tale's free-chapter narration — so /en renders the control. Its
 * object does not exist in the local buckets: every test that plays installs
 * page-scoped routes answering the sample URLs ("/samples/") and the
 * free-chapter stream ("/api/stream/") with the committed fixture MP3
 * (Range-aware), the e2e/player.spec.ts convention.
 *
 * /de has no live sample seeded: its home page must show no control at all
 * (content-catalog "No live sample").
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, type Route, test } from "@playwright/test";

const REPO_ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const FIXTURE_MP3 = readFileSync(join(REPO_ROOT, "e2e/fixtures/tone-30s.mp3"));

const EN_HOME = "/en";
const DE_HOME = "/de";

const SAMPLE_AUDIO = '[data-testid="voice-sample"] audio';
const EPISODE_AUDIO = 'audio[src^="/api/stream/"]';

/** Range-aware fixture answer (player.spec.ts's handler, shared shape). */
async function installAudioRoutes(page: Page): Promise<void> {
	const serve = async (route: Route) => {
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
	};
	await page.route("**/samples/**", serve);
	await page.route("**/api/stream/**", serve);
}

/** `audio.paused` of the FIRST element matching `selector` (null: absent). */
async function audioPaused(page: Page, selector: string): Promise<boolean | null> {
	return page.evaluate((sel) => {
		const audio = document.querySelector<HTMLAudioElement>(sel);
		return audio ? audio.paused : null;
	}, selector);
}

test.beforeEach(async ({ page }) => {
	await installAudioRoutes(page);
});

test("en offers the sample between the tagline and tonight's story; de shows none", async ({
	page,
}) => {
	await page.goto(EN_HOME);
	const sample = page.getByTestId("voice-sample");
	await expect(sample).toBeVisible();
	// One line: length, source tale, the AI-narration statement.
	await expect(sample).toContainText("Hear the voices");
	await expect(sample).toContainText("30 seconds from");
	await expect(sample).toContainText("The Three Little Pigs");
	await expect(sample).toContainText("Narrated by AI voices.");
	// DOM order: after the h1 tagline, before tonight's story.
	const order = await page.evaluate(() => {
		const tagline = document.querySelector('[data-testid="home-tagline"]');
		const sampleEl = document.querySelector('[data-testid="voice-sample"]');
		const tonight = document.getElementById("tonights-story");
		const isBefore = (a: Element | null, b: Element | null): boolean =>
			a !== null &&
			b !== null &&
			(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
		return {
			taglineFirst: isBefore(tagline, sampleEl),
			beforeTonight: isBefore(sampleEl, tonight),
		};
	});
	expect(order.taglineFirst).toBe(true);
	expect(order.beforeTonight).toBe(true);

	// A language with no live sample: no control at all — no placeholder.
	await page.goto(DE_HOME);
	await expect(page.getByTestId("voice-sample")).toHaveCount(0);
});

test("nothing of the sample loads before the press, and play never navigates", async ({ page }) => {
	const sampleRequests: string[] = [];
	page.on("request", (request) => {
		if (/\/samples\//.test(request.url())) {
			sampleRequests.push(request.url());
		}
	});
	await page.goto(EN_HOME);
	// preload="none": no sample bytes before the press.
	expect(sampleRequests).toHaveLength(0);

	await page.getByTestId("voice-sample-play").click();
	await expect.poll(() => audioPaused(page, SAMPLE_AUDIO), { timeout: 15_000 }).toBe(false);
	// Any follow-up media request would have arrived by now: exactly one.
	await page.waitForTimeout(500);
	expect(sampleRequests).toHaveLength(1);
	// In place: no navigation occurred.
	expect(new URL(page.url()).pathname).toBe(EN_HOME);
});

test("tonight's story and the sample never play at the same time", async ({ page }) => {
	await page.goto(EN_HOME);

	// Sample playing, then tonight's story starts: the sample pauses.
	await page.getByTestId("voice-sample-play").click();
	await expect.poll(() => audioPaused(page, SAMPLE_AUDIO), { timeout: 15_000 }).toBe(false);
	await page.getByRole("button", { name: "Play", exact: true }).click();
	await expect.poll(() => audioPaused(page, EPISODE_AUDIO), { timeout: 15_000 }).toBe(false);
	await expect.poll(() => audioPaused(page, SAMPLE_AUDIO)).toBe(true);

	// And the other way round: the sample starting pauses tonight's player.
	await page.getByTestId("voice-sample-play").click();
	await expect.poll(() => audioPaused(page, SAMPLE_AUDIO)).toBe(false);
	await expect.poll(() => audioPaused(page, EPISODE_AUDIO)).toBe(true);
});
