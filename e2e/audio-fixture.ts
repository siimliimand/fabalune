import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";

/**
 * The committed 30 s fixture MP3 served for every stream request of a page
 * (Range-aware) — the same approach as e2e/player.spec.ts: locally the
 * free-audio 302 target serves nothing, so suites that PLAY route the
 * stream to the fixture. The stream endpoint's own contract stays covered
 * by e2e/stream.spec.ts.
 */
const REPO_ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const FIXTURE_MP3 = readFileSync(join(REPO_ROOT, "e2e/fixtures/tone-30s.mp3"));

export async function installAudioRoute(page: Page, onRequest?: () => void): Promise<void> {
	await page.route("**/api/stream/**", async (route) => {
		onRequest?.();
		const range = route.request().headers().range;
		const match = range ? /bytes=(\d+)-/.exec(range) : null;
		if (match?.[1]) {
			const start = Number(match[1]);
			await route.fulfill({
				status: 206,
				contentType: "audio/mpeg",
				headers: {
					"Content-Range": `bytes ${start}-${FIXTURE_MP3.length - 1}/${FIXTURE_MP3.length}`,
					"Accept-Ranges": "bytes",
				},
				body: FIXTURE_MP3.subarray(start),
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

export type AudioState = { paused: boolean; current: number; duration: number };

export async function audioState(page: Page): Promise<AudioState | null> {
	return page.evaluate(() => {
		const audio = document.querySelector("audio");
		return audio
			? { paused: audio.paused, current: audio.currentTime, duration: audio.duration }
			: null;
	});
}
