// Bedtime-mode capture (the 2026-11-28 critique's audit gap): the design
// pipeline could not toggle bedtime, so dark-theme regressions like the
// incomplete remap table shipped unseen. This script sets fab:bedtime
// before navigation (exactly what BedtimeToggle persists) and screenshots
// the public surfaces at both shipping viewports. Run against a local
// server:
//
//   pnpm exec tsx scripts/bedtime-shots.ts http://localhost:3122 [outdir]
//
// Screenshots land in /tmp/fabaluna-bedtime/ by default; eyeball them —
// anything near-white on the warm-dark palette is a remap gap.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:3122";
const outDir = process.argv[3] ?? "/tmp/fabaluna-bedtime";

const PAGES: Array<[string, string]> = [
	["home", "/en"],
	["catalog", "/en/stories"],
	["tale", "/en/stories/seed-the-three-little-pigs"],
	["book", "/en/stories/seed-the-wonderful-wizard-of-oz"],
	["episode-locked", "/en/stories/seed-the-wonderful-wizard-of-oz/2"],
];

const VIEWPORTS = [
	["desktop", 1440, 900],
	["phone", 390, 844],
] as const;

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
for (const [wName, width, height] of VIEWPORTS) {
	const context = await browser.newContext({ viewport: { width, height } });
	for (const [pName, path] of PAGES) {
		const page = await context.newPage();
		// Bedtime is read from localStorage pre-paint by the [lang] layout's
		// bootstrap; setting it before goto means every capture is dark.
		await page.addInitScript(() => {
			window.localStorage.setItem("fab:bedtime", "on");
		});
		await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
		await page.screenshot({
			path: join(outDir, `${pName}-${wName}.png`),
			fullPage: true,
		});
		await page.close();
		console.log(`${pName}-${wName}.png`);
	}
	await context.close();
}
await browser.close();
