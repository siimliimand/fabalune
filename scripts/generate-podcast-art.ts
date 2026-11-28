// Generates the committed podcast channel art (add-podcast-feed task 2.3,
// design decision 6): a 1400×1400 screenshot of a local HTML template taken
// with Playwright — the og-default precedent, no rasterizer dependency. Run
// manually and commit the result:
//
//   pnpm exec tsx scripts/generate-podcast-art.ts
//
// Apple/Spotify require square art of at least 1400×1400 to accept a show,
// and Apple rejects files above 512 kB — keep the committed PNG under that.
// The art is language-neutral (the og-default note): the channel
// <itunes:image> serves every language until the pipeline produces real
// covers (site plan §7.10). The template below is the single source of the
// art's look.

import { statSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const WIDTH = 1400;
const HEIGHT = 1400;
const OUT_PATH = join(import.meta.dirname, "..", "public", "podcast-art.png");
const MAX_BYTES = 512 * 1024;

const TEMPLATE = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${WIDTH}px; height: ${HEIGHT}px; }
  body {
    display: flex; flex-direction: column; justify-content: center;
    padding: 0 128px;
    background: linear-gradient(150deg, #fafaf9 0%, #f5f5f4 55%, #e7e5e4 100%);
    font-family: ui-serif, Georgia, "Times New Roman", serif;
    color: #171717;
  }
  .brand {
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    font-size: 34px; font-weight: 700; letter-spacing: 0.18em;
    text-transform: uppercase; color: #57534e;
  }
  h1 { font-size: 116px; line-height: 1.06; font-weight: 700; margin-top: 44px; }
  h1 .accent { color: #b45309; }
  p {
    margin-top: 44px; font-size: 44px; line-height: 1.4;
    color: #57534e; max-width: 1050px;
  }
  .rule { margin-top: 64px; width: 160px; height: 8px; background: #b45309; border-radius: 4px; }
</style>
</head>
<body>
  <div class="brand">Fabaluna</div>
  <h1>Classic stories,<br>told <span class="accent">aloud</span>.</h1>
  <p>Free bedtime tales for children, narrated with AI voices.</p>
  <div class="rule"></div>
</body>
</html>`;

async function main(): Promise<void> {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
		await page.setContent(TEMPLATE, { waitUntil: "load" });
		await page.screenshot({ path: OUT_PATH, type: "png" });
		const bytes = statSync(OUT_PATH).size;
		if (bytes > MAX_BYTES) {
			throw new Error(`podcast-art.png is ${bytes} bytes — Apple's limit is ${MAX_BYTES}`);
		}
		console.log(
			`podcast-art: wrote ${OUT_PATH} (${WIDTH}x${HEIGHT}, ${(bytes / 1024).toFixed(0)} kB)`,
		);
	} finally {
		await browser.close();
	}
}

main().catch((error: unknown) => {
	console.error("podcast-art: failed:", error instanceof Error ? error.message : error);
	process.exit(1);
});
