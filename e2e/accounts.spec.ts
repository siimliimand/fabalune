/**
 * Task 4.2 (add-free-accounts): end-to-end proof of the free-account value
 * loop on the real surface — favorites and resume-across-devices (site plan
 * §2) plus the deletion flow (the accounts baseline).
 *
 * Reuses the sign-in mechanics proven in e2e/signin.spec.ts (link request
 * via the real /en/signin form, token polled out of local D1, verify GET):
 * the suite signs in ONCE, captures the cookie jar, and drives:
 *
 *   1. the favorites heart as an ANONYMOUS visitor: a sign-in link carrying
 *      the tale's path as the post-sign-in return (design decision 3);
 *   2. the favorites roundtrip signed-in: heart click → optimistic state →
 *      /en/account lists the story (best-available-version link), D1 has
 *      the row;
 *   3. cross-context progress: device A (signed-in context) plays the tale
 *      for a few seconds and closes (pagehide beacon flushes the position);
 *      device B (a SECOND context with the same signed-in user, empty
 *      localStorage — the cross-device scenario in miniature) opens the same
 *      page, presses play and resumes at A's position. The sync point is
 *      the server row polled out of D1, exactly what a real second device
 *      would read;
 *   4. deletion: typed confirmation → POST /api/account/delete → back on
 *      the signed-out home; D1 polls prove every per-user row is gone
 *      (user, session, account, favorites, progress, email_preferences) and
 *      /api/auth/get-session answers null.
 *   5. the weekly email (add-weekly-email task 4.1): the account toggle
 *      persists across reload (the server row is the truth); a minted
 *      unsubscribe link (the pure token module + the dev signing key)
 *      flips the preference signed-out — the confirmation page renders and
 *      D1 reads off — and the account page shows it unchecked.
 *
 * The audio comes from the committed fixture MP3 (e2e/fixtures/tone-30s.mp3)
 * served by a page-scoped route — locally the free-chapter 302 target 404s
 * (no real public bucket), the same trick e2e/player.spec.ts uses. Chromium
 * launches with the autoplay policy relaxed (gestureless play after the
 * programmatic seek); WebKit's half of cross-device playback is the physical
 * device checklist (owner-runbook Phase 5).
 *
 * Rerun safety: the address is fixed by .dev.vars AUTH_ALLOWED_EMAILS
 * (accounts-e2e@example.com — a DEDICATED address: the other suites sign in
 * as e2e@example.com in parallel workers, and a wipe here would pull their
 * sessions out from under them); beforeAll/afterAll wipe every row for it
 * (child tables first).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { signUnsubscribeToken } from "../src/lib/email/unsubscribe-token";
import { waitForTurnstileToken } from "./turnstile";

const REPO_ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const WRANGLER_BIN = join(REPO_ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const D1_DATABASE = "fabaluna-db";
const FIXTURE_MP3 = readFileSync(join(REPO_ROOT, "e2e/fixtures/tone-30s.mp3"));

const EMAIL = "accounts-e2e@example.com";
const EMAIL_LITERAL = `'${EMAIL}'`;
const TALE_PATH = "/en/stories/seed-the-three-little-pigs";
const TALE_TITLE = "The Three Little Pigs";
const IDENTIFIER_PREFIX = "magic-link:";

test.use({
	launchOptions: async ({ browserName }, use) => {
		await use(
			browserName === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] } : {},
		);
	},
});

// ---------------------------------------------------------------------------
// D1 helpers (e2e/signin.spec.ts's pattern)
// ---------------------------------------------------------------------------

type D1Result = { results: Array<Record<string, unknown>>; success: boolean };

function d1(statements: string): Array<D1Result> {
	const stdout = execFileSync(
		process.execPath,
		[
			WRANGLER_BIN,
			"d1",
			"execute",
			D1_DATABASE,
			"--local",
			"-y",
			"--json",
			"--command",
			statements,
		],
		{ cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 60_000 },
	);
	const parsed = JSON.parse(stdout) as Array<D1Result & { error?: unknown }>;
	if (!Array.isArray(parsed) || parsed.some((entry) => !entry.success)) {
		throw new Error(`D1 statement failed: ${JSON.stringify(parsed)}`);
	}
	return parsed;
}

function d1Scalar(sql: string): unknown {
	const [entry] = d1(sql);
	const [row] = entry.results;
	return row?.[Object.keys(row ?? { v: null })[0]] ?? null;
}

/** Delete every row for the address across ALL per-user tables (child first). */
function deleteRows(emailLiteral: string): void {
	d1(
		[
			`DELETE FROM favorites WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
			`DELETE FROM progress WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
			`DELETE FROM email_preferences WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
			`DELETE FROM listen_user_days WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
			`UPDATE listen_events SET user_id = NULL WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
			`DELETE FROM subscriptions WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
			`DELETE FROM verification WHERE json_extract(value, '$.email') = ${emailLiteral};`,
			`DELETE FROM session WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
			`DELETE FROM account WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
			`DELETE FROM user WHERE email = ${emailLiteral};`,
		].join("\n"),
	);
}

/** Per-user row counts for the deletion assertions. */
function userRowCounts(emailLiteral: string): Record<string, unknown> {
	const scalar = (sql: string): unknown => d1Scalar(sql);
	return {
		user: scalar(`SELECT COUNT(*) FROM user WHERE email = ${emailLiteral};`),
		session: scalar(
			`SELECT COUNT(*) FROM session WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
		),
		account: scalar(
			`SELECT COUNT(*) FROM account WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
		),
		favorites: scalar(
			`SELECT COUNT(*) FROM favorites WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
		),
		progress: scalar(
			`SELECT COUNT(*) FROM progress WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
		),
		emailPreferences: scalar(
			`SELECT COUNT(*) FROM email_preferences WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
		),
	};
}

/**
 * The dev signing key for unsubscribe-link minting: .dev.vars (gitignored)
 * when present, else the committed .dev.vars.example template — CI's
 * preview builds from the example, so both must carry the same value.
 */
function devSigningKey(): string {
	for (const name of [".dev.vars", ".dev.vars.example"]) {
		const path = join(REPO_ROOT, name);
		if (existsSync(path)) {
			const match = /^BETTER_AUTH_SECRET=(.+)$/m.exec(readFileSync(path, "utf8"));
			if (match) {
				return match[1].trim();
			}
		}
	}
	throw new Error("no BETTER_AUTH_SECRET in .dev.vars(.example) — cannot mint unsubscribe links");
}

// ---------------------------------------------------------------------------
// Sign-in + audio helpers
// ---------------------------------------------------------------------------

/**
 * Sign in through the REAL /en/signin form (same-origin fetch + D1 token
 * poll + verify GET) and return the cookie-jar state — the same mechanics
 * e2e/signin.spec.ts proves step by step; this suite only consumes them.
 */
async function createSignedInState(browser: Browser): Promise<BrowserContext> {
	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto("/en/signin");
	await page.getByLabel("Email").fill(EMAIL);
	await waitForTurnstileToken(page);
	await page.getByRole("button", { name: "Send sign-in link" }).click();
	await expect(page.getByRole("status")).toContainText("a link is on its way");

	let token: string | null = null;
	await expect
		.poll(() => {
			const identifier = d1Scalar(
				`SELECT identifier FROM verification
				 WHERE identifier LIKE 'magic-link:%'
				   AND json_extract(value, '$.email') = ${EMAIL_LITERAL}
				 ORDER BY created_at DESC LIMIT 1;`,
			);
			token =
				typeof identifier === "string" && identifier.startsWith(IDENTIFIER_PREFIX)
					? identifier.slice(IDENTIFIER_PREFIX.length)
					: null;
			return token === null ? "pending" : "stored";
		})
		.toBe("stored");

	const url = new URL("/api/auth/magic-link/verify", "http://localhost:8787");
	url.searchParams.set("token", token ?? "");
	url.searchParams.set("callbackURL", "/en/account");
	await page.goto(url.toString());
	await expect(page).toHaveURL(/\/en\/account$/);
	await expect(page.getByText(EMAIL)).toBeVisible();
	return context;
}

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

// ---------------------------------------------------------------------------
// The suite (serial: one signed-in identity flows through the tests)
// ---------------------------------------------------------------------------

test.describe.configure({ mode: "serial" });

/** The signed-in cookie jar, created once and reused by later tests. */
let signedInState: Awaited<ReturnType<BrowserContext["storageState"]>> | null = null;

test.beforeAll(() => {
	deleteRows(EMAIL_LITERAL);
	const counts = userRowCounts(EMAIL_LITERAL);
	for (const value of Object.values(counts)) {
		expect(value).toBe(0);
	}
});

test.afterAll(() => {
	// The deletion test already wiped the user; a crashed run may leave rows.
	deleteRows(EMAIL_LITERAL);
	const counts = userRowCounts(EMAIL_LITERAL);
	for (const value of Object.values(counts)) {
		expect(value).toBe(0);
	}
});

test("an anonymous visitor's heart is a sign-in link with the return path", async ({ page }) => {
	await page.goto(TALE_PATH);
	const heart = page.getByRole("link", { name: "Sign in to save favorites" });
	await expect(heart).toBeVisible();
	const href = await heart.getAttribute("href");
	expect(href).toBe(`/en/signin?return=${encodeURIComponent(TALE_PATH)}`);
});

test("the favorites roundtrip: heart click → the account area lists the story", async ({
	browser,
}) => {
	const context = await createSignedInState(browser);
	signedInState = await context.storageState();
	const page = await context.newPage();

	await page.goto(TALE_PATH);
	// Mount-time GET /api/favorites resolves the initial (empty) state; the
	// heart becomes a toggle once the answer arrived.
	const heart = page.getByRole("button", { name: "Add to favorites" });
	await expect(heart).toBeVisible({ timeout: 15_000 });
	await heart.click();
	// Optimistic state flips immediately; wait for the POST to land by
	// polling D1 — the same out-of-band sync trick as the sign-in token.
	await expect
		.poll(
			() =>
				d1Scalar(
					`SELECT COUNT(*) FROM favorites WHERE user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL});`,
				),
			{ timeout: 30_000, intervals: [500] },
		)
		.toBe(1);
	// The optimistic fill is visible without a reload.
	await expect(page.getByRole("button", { name: "Remove from favorites" })).toBeVisible();

	// The account area lists the story (the server query's best-available
	// version link — the same language here).
	const account = await context.newPage();
	await account.goto("/en/account");
	await expect(account.getByRole("link", { name: TALE_TITLE })).toBeVisible();

	await context.close();
});

test("progress follows the signed-in user across contexts (the cross-device scenario)", async ({
	browser,
}) => {
	expect(signedInState).not.toBeNull();

	// --- Device A: play, seek to 10 s, let a save fire, close (beacon). ---
	const deviceA = await browser.newContext({ storageState: signedInState ?? undefined });
	const pageA = await deviceA.newPage();
	await installAudioRoute(pageA);
	await pageA.goto(TALE_PATH);
	await pressPlay(pageA);
	await pageA.evaluate(() => {
		const audio = document.querySelector("audio");
		if (audio) {
			audio.currentTime = 10;
		}
	});
	// The first timeupdate after the mount GET triggers the throttled server
	// save immediately (the throttle window starts empty); wait for the row.
	await expect
		.poll(
			() =>
				d1Scalar(
					`SELECT position_s FROM progress WHERE user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL}) LIMIT 1;`,
				),
			{ timeout: 30_000, intervals: [500] },
		)
		.toBeGreaterThanOrEqual(8);
	await deviceA.close();

	// --- Device B: a SECOND context with the same user, EMPTY localStorage —
	// exactly what another device looks like. Press play; the player loads
	// the server position and resumes at it. ---
	const deviceB = await browser.newContext({ storageState: signedInState ?? undefined });
	const pageB = await deviceB.newPage();
	await installAudioRoute(pageB);
	await pageB.goto(TALE_PATH);
	// Prove the local store really is empty on this fresh context (the
	// player has not saved anything before play): without the server row
	// this playback would start at 0.
	const localBefore = await pageB.evaluate(() => localStorage.length);
	expect(localBefore).toBe(0);

	await pressPlay(pageB);
	await expect
		.poll(async () => (await audioState(pageB))?.current ?? 0, { timeout: 15_000 })
		.toBeGreaterThanOrEqual(8);
	const state = await audioState(pageB);
	expect(state?.current ?? 0).toBeLessThan(25); // ~10 s, not the episode end

	await deviceB.close();
});

test("the weekly-email toggle persists across reload (the server row is the truth)", async ({
	browser,
}) => {
	expect(signedInState).not.toBeNull();
	const context = await browser.newContext({ storageState: signedInState ?? undefined });
	const page = await context.newPage();
	await page.goto("/en/account");

	// Fresh user: the preference is off (the default; absent row).
	const checkbox = page.getByLabel("Send me the weekly story email");
	await expect(checkbox).toBeVisible();
	await expect(checkbox).not.toBeChecked();

	// Opt in; the POST lands (polled out of D1 — the out-of-band sync).
	await checkbox.check();
	await expect
		.poll(
			() =>
				d1Scalar(
					`SELECT weekly_opt_in FROM email_preferences WHERE user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL});`,
				),
			{ timeout: 30_000, intervals: [500] },
		)
		.toBe(1);

	// Reload: the checkbox reads the SERVER value — still on.
	await page.reload();
	await expect(page.getByLabel("Send me the weekly story email")).toBeChecked();

	await context.close();
});

test("a minted unsubscribe link confirms, then flips the preference signed-out", async ({
	browser,
}) => {
	expect(signedInState).not.toBeNull();

	// The user is opted in from the previous test; mint the link exactly
	// the runtime would (pure token module + the dev key).
	const token = await signUnsubscribeToken(
		String(d1Scalar(`SELECT id FROM user WHERE email = ${EMAIL_LITERAL};`)),
		devSigningKey(),
	);

	// A FRESH context: signed-out — the bearer link needs no session.
	const anonymous = await browser.newContext();
	const page = await anonymous.newPage();
	await page.goto(`/en/unsubscribe?token=${token}`);

	// Two-step in the browser (harden-review-findings 2.3): the link first
	// asks, and the preference survives the ask.
	await expect(page.getByRole("heading", { name: "Confirm unsubscribe" })).toBeVisible();
	await expect
		.poll(
			() =>
				d1Scalar(
					`SELECT weekly_opt_in FROM email_preferences WHERE user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL});`,
				),
			{ timeout: 30_000, intervals: [500] },
		)
		.toBe(1);

	// The confirmation flips it.
	await page.getByRole("button", { name: "Yes, unsubscribe" }).click();
	await expect(page.getByRole("heading", { name: "You are unsubscribed" })).toBeVisible();
	await expect
		.poll(
			() =>
				d1Scalar(
					`SELECT weekly_opt_in FROM email_preferences WHERE user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL});`,
				),
			{ timeout: 30_000, intervals: [500] },
		)
		.toBe(0);

	// Idempotent: confirming again confirms again, stays off.
	await page.goto(`/en/unsubscribe?token=${token}`);
	await page.getByRole("button", { name: "Yes, unsubscribe" }).click();
	await expect(page.getByRole("heading", { name: "You are unsubscribed" })).toBeVisible();

	// A tampered token is refused and flips nothing.
	await page.goto(`/en/unsubscribe?token=${token}x`);
	await expect(page.getByRole("heading", { name: "This link is not valid" })).toBeVisible();

	// The account page (signed-in) shows the preference off.
	const account = await browser.newContext({ storageState: signedInState ?? undefined });
	const accountPage = await account.newPage();
	await accountPage.goto("/en/account");
	await expect(accountPage.getByLabel("Send me the weekly story email")).not.toBeChecked();

	await anonymous.close();
	await account.close();
});

test("deleting the account wipes every row and ends signed-out", async ({ browser }) => {
	expect(signedInState).not.toBeNull();

	// Pre-state: the rows the earlier tests created still exist.
	const before = userRowCounts(EMAIL_LITERAL);
	expect(before.user).toBe(1);
	expect(before.favorites).toBe(1);
	expect(before.progress).toBe(1);
	expect(before.emailPreferences).toBe(1);

	const context = await browser.newContext({ storageState: signedInState ?? undefined });
	const page = await context.newPage();
	await page.goto("/en/account");
	await expect(page.getByText(EMAIL)).toBeVisible();

	// Open the destructive section, type the email to confirm, delete.
	await page.getByRole("button", { name: "Delete my account", exact: true }).click();
	const confirmation = page.getByLabel(`Type ${EMAIL} to confirm`);
	await confirmation.fill(EMAIL);
	// The wrong email keeps the button disabled (typed confirmation pins).
	await confirmation.fill("wrong@example.com");
	await expect(page.getByRole("button", { name: "Delete my account", exact: true })).toBeDisabled();
	await confirmation.fill(EMAIL);
	await page.getByRole("button", { name: "Delete my account", exact: true }).click();

	// Success navigates home; the wipe removed the session rows, so the site
	// renders signed-out.
	await page.waitForURL(/\/en$/);
	const session = await context.request.get("/api/auth/get-session");
	expect(session.status()).toBe(200);
	expect(await session.json()).toBeNull();

	// Every per-user store is gone (D1 polls — the spec's existing helper
	// pattern; the wipe is the server's transaction, asserted from outside).
	await expect
		.poll(() => userRowCounts(EMAIL_LITERAL), { timeout: 30_000, intervals: [500] })
		.toEqual({
			user: 0,
			session: 0,
			account: 0,
			favorites: 0,
			progress: 0,
			emailPreferences: 0,
		});

	await context.close();
});
