// Generates the committed default Open Graph card (add-seo-base task 2.4,
// design decision 6): a 1200×630 screenshot of a local HTML template taken
// with Playwright — the repo already depends on Playwright, so no
// rasterizer dependency is added. Run manually and commit the result:
//
//   pnpm exec tsx scripts/generate-og-default.ts
//
// The card is language-neutral (design risk note): one image serves every
// language until the pipeline produces per-language art (site plan §7.10).
// The template below is the single source of the card's look.

import { join } from "node:path";
import { chromium } from "@playwright/test";

const WIDTH = 1200;
const HEIGHT = 630;
const OUT_PATH = join(import.meta.dirname, "..", "public", "og-default.png");

const TEMPLATE = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${WIDTH}px; height: ${HEIGHT}px; }
  body {
    display: flex; flex-direction: column; justify-content: center;
    padding: 0 96px;
    background: linear-gradient(150deg, #fafaf9 0%, #f5f5f4 55%, #e7e5e4 100%);
    font-family: ui-serif, Georgia, "Times New Roman", serif;
    color: #171717;
  }
  .brand {
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    font-size: 30px; font-weight: 700; letter-spacing: 0.18em;
    text-transform: uppercase; color: #57534e;
  }
  h1 { font-size: 84px; line-height: 1.08; font-weight: 700; margin-top: 28px; }
  h1 .accent { color: #b45309; }
  p {
    margin-top: 28px; font-size: 32px; line-height: 1.4;
    color: #57534e; max-width: 900px;
  }
  .rule { margin-top: 44px; width: 120px; height: 6px; background: #b45309; border-radius: 3px; }
</style>
</head>
<body>
  <div class="brand">Fabaluna</div>
  <h1>Classic stories,<br>told <span class="accent">aloud</span>.</h1>
  <p>Public-domain tales and books, retold for children and narrated with AI voices.</p>
  <div class="rule"></div>
</body>
</html>`;

async function main(): Promise<void> {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
		await page.setContent(TEMPLATE, { waitUntil: "load" });
		await page.screenshot({ path: OUT_PATH, type: "png" });
		console.log(`og-default: wrote ${OUT_PATH} (${WIDTH}x${HEIGHT})`);
	} finally {
		await browser.close();
	}
}

main().catch((error: unknown) => {
	console.error("og-default: failed:", error instanceof Error ? error.message : error);
	process.exit(1);
});
