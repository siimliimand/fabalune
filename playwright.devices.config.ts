import { defineConfig, devices } from "@playwright/test";
import baseConfig from "./playwright.config";

/**
 * Device-matrix e2e: the same suites as `pnpm test:e2e`, but driven through
 * mobile device profiles instead of desktop Chrome — the automatable part of
 * the spike's device checklists (stage-0 tasks 12.1–12.2, finding 24):
 *
 *   pnpm test:e2e:devices
 *
 * - "iphone-safari"  — WebKit (Safari's engine) with the iPhone profile:
 *   touch, mobile viewport and Safari UA. Covers free/paid playback, seek
 *   and the auth gates the way mobile Safari exercises them.
 * - "android-chrome" — Chromium with the Pixel profile (mobile UA, viewport,
 *   touch) for the Android side.
 *
 * What this CANNOT cover stays physical (owner-runbook Phase 5): locked-
 * screen playback continuing, lock-screen controls and real backgrounding —
 * those need an actual phone. Run this matrix locally against the preview
 * server after any change that touches the stream or auth paths; it is
 * deliberately NOT part of `test:e2e`/CI (WebKit needs extra system deps and
 * the serialised suites triple in runtime).
 */
export default defineConfig({
	...baseConfig,
	projects: [
		{ name: "iphone-safari", use: { ...devices["iPhone 14"] } },
		{ name: "android-chrome", use: { ...devices["Pixel 7"] } },
	],
});
