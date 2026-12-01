import { defineConfig, devices } from "@playwright/test";
import { daytimeTimezone } from "./e2e/daytime-timezone";

// End-to-end tests run against the OpenNext preview (workerd) server.
export default defineConfig({
	testDir: "./e2e",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	// Always 1: signin.spec.ts and stream.spec.ts both sign in the same fixed
	// allowlisted address and clean up auth rows in their fixtures — in
	// parallel those fixtures race each other (empirically confirmed). One
	// worker serialises the suites; the whole e2e run stays ~90 s.
	workers: 1,
	reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
	use: {
		baseURL: "http://localhost:8787",
		trace: "on-first-retry",
		// Local noon at the start of the run, so the evening bedtime default
		// never flips daylight assertions (e2e/daytime-timezone.ts).
		timezoneId: daytimeTimezone(),
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
	webServer: {
		command: "pnpm preview",
		url: "http://localhost:8787",
		reuseExistingServer: !process.env.CI,
		// The cold path — `opennextjs-cloudflare build` from a clean cache —
		// exceeded 180 s locally (2026-11-28, after killing a stale preview
		// server + wiping .open-next/cache); give the full build room to
		// finish instead of failing the run before a single test.
		timeout: 420_000,
	},
});
