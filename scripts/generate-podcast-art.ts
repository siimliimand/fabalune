// Generates the committed podcast channel art, one file per language
// (add-podcast-feed task 2.3, design decision 6; per-language since
// 2026-12-04): a 1400×1400 screenshot of a local HTML template taken with
// Playwright — the og-default precedent, no rasterizer dependency. Run
// manually and commit the results:
//
//   pnpm exec tsx scripts/generate-podcast-art.ts
//
// Writes public/podcast-art-<lang>.png for every language in TAGLINES (keep
// it in step with ENABLED_LANGUAGES; the feed route serves
// podcastArtPath(lang)). Apple/Spotify require square art of at least
// 1400×1400, and Apple rejects files above 512 kB — the script refuses to
// leave a larger file.
//
// The look is built for the size podcast apps actually show (≈60–300 px):
// the favicon's moon-and-star mark and the wordmark on the bedtime
// background, so the show reads as Fabaluna at a glance. The tagline is
// localized and carries the AI-narration disclosure.

import { statSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const WIDTH = 1400;
const HEIGHT = 1400;
const MAX_BYTES = 512 * 1024;
const PUBLIC_DIR = join(import.meta.dirname, "..", "public");

/** Per-language tagline: what the show is, and that AI voices narrate it. */
const TAGLINES: Record<string, { tagline: string; disclosure: string }> = {
	en: { tagline: "Classic stories for children", disclosure: "Narrated with AI voices" },
	de: { tagline: "Klassische Geschichten für Kinder", disclosure: "Gelesen von KI-Stimmen" },
};

/** The favicon's mark (public/favicon.svg), without its tile. */
const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="56 96 352 352" width="460" height="460">
  <path fill="#f1d9a0" d="M218.13 106.58A166 166 0 1 0 380.12 346.95A148 148 0 0 1 218.13 106.58Z"/>
  <path fill="#f1d9a0" d="M352 132l13 33 33 13-33 13-13 33-13-33-33-13 33-13z"/>
</svg>`;

function template(lang: string, tagline: string, disclosure: string): string {
	return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${WIDTH}px; height: ${HEIGHT}px; }
  body {
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    text-align: center;
    background: #14110d;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  }
  .mark { display: block; }
  .name {
    margin-top: 56px; font-size: 176px; font-weight: 600; letter-spacing: -0.01em;
    line-height: 1; color: #f1d9a0;
  }
  .tagline { margin-top: 52px; font-size: 64px; font-weight: 500; line-height: 1.2; color: #e8dfd0; }
  .disclosure { margin-top: 24px; font-size: 44px; font-weight: 400; color: #b3a899; }
</style>
</head>
<body>
  <div class="mark">${MARK}</div>
  <div class="name">Fabaluna</div>
  <div class="tagline">${tagline}</div>
  <div class="disclosure">${disclosure}</div>
</body>
</html>`;
}

async function main(): Promise<void> {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
		for (const [lang, { tagline, disclosure }] of Object.entries(TAGLINES)) {
			const outPath = join(PUBLIC_DIR, `podcast-art-${lang}.png`);
			await page.setContent(template(lang, tagline, disclosure), { waitUntil: "load" });
			await page.screenshot({ path: outPath, type: "png" });
			const bytes = statSync(outPath).size;
			if (bytes > MAX_BYTES) {
				throw new Error(`${outPath} is ${bytes} bytes — Apple's limit is ${MAX_BYTES}`);
			}
			console.log(
				`podcast-art: wrote ${outPath} (${WIDTH}x${HEIGHT}, ${(bytes / 1024).toFixed(0)} kB)`,
			);
		}
	} finally {
		await browser.close();
	}
}

main().catch((error: unknown) => {
	console.error("podcast-art: failed:", error instanceof Error ? error.message : error);
	process.exit(1);
});
