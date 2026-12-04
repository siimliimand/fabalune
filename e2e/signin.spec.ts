/**
 * Task 4.1 (add-free-accounts): end-to-end proof of the magic-link sign-in
 * flow on the REAL surface — the localized /en/signin page (the spike's
 * top-level /signin page is deleted, design decision 1).
 *
 * One serial flow against the OpenNext preview Worker (playwright.config.ts
 * webServer: `pnpm preview`, port 8787):
 *
 *   1. request a link: drive the real /en/signin form (POST
 *      /api/auth/sign-in/magic-link goes out as a same-origin browser fetch,
 *      which is what better-auth's CSRF Origin check expects; the Turnstile
 *      gate is skipped in development and the widget carries Cloudflare's
 *      always-pass dummy key, so the flow needs no interaction);
 *   2. open the link: navigate to the emailed verify URL, land on
 *      /en/account signed in (session cookie set by the 302; the account
 *      area shows the email and the sign-in prompt is gone);
 *   3. reuse the link: a brand-new cookieless context re-visits the SAME
 *      verify URL and is refused — verification rows are single-use;
 *   4. sign out: click the account page's sign-out button and confirm the
 *      sign-in prompt is back and /api/auth/get-session reports no session;
 *   5. refuse a stranger: a NON-allowlisted address gets the SAME neutral
 *      check-your-inbox status (response identity) and ends up with NO
 *      user/session/account row. The plugin DOES store an undelivered
 *      verification row (createVerificationValue runs before sendMagicLink
 *      in better-auth 1.7.28), so the proof that the link is worthless is
 *      end-to-end: poll the undelivered token out of D1, open the verify
 *      URL in a cookie-less context and watch the second allowlist gate
 *      (user.create hook) refuse it (audit D-m6).
 *
 * Why the token is read from D1 and not the console: in development/preview
 * the sender LOGS the link (`[magic-link] dev mode, ...`, see
 * src/lib/auth/magic-link.ts) instead of emailing it, and Playwright cannot
 * read workerd stdout — so beforeAll first deletes leftover verification rows
 * for the allowlisted address and the test polls local D1 (wrangler, same
 * .wrangler/state/v3 the preview server reads) for the row created by THIS
 * run's sign-in POST.
 *
 * Token storage shape (verified in better-auth 1.7.28,
 * dist/plugins/magic-link/index.mjs + dist/db/verification-token-storage.mjs;
 * our config sets no `verification` option and the plugin defaults
 * `storeToken: "plain"`, so nothing is hashed):
 *   verification.identifier = "magic-link:<token>"   (the token lives HERE,
 *     in the identifier suffix — not in `value`)
 *   verification.value      = JSON {"type":"magic-link","email":...}
 * The verify endpoint looks up exactly "magic-link:<query token>",
 * atomically consumes (deletes) the row, then creates the session and
 * redirects to callbackURL. A consumed/unknown token redirects to
 * `<callbackURL>?error=INVALID_TOKEN` (errorCallbackURL defaults to
 * callbackURL) WITHOUT setting a cookie — assertion 3 checks that landing.
 *
 * Behavioural notes:
 *   - The magic-link plugin rate-limits its two paths (60 s window, plugin
 *     default max 5). In development/preview src/lib/auth/server.ts relaxes
 *     the limiter to 20 per 60 s, and the AUTH_LIMITER binding guard is
 *     skipped in development (route-guard.ts), so this suite's matching
 *     POSTs stay under the caps; production/staging keep the defaults.
 *   - The token expires after 300 s (plugin default); the whole flow runs in
 *     well under that.
 *   - The preview run rebuilds the Worker from the current tree, but
 *     `reuseExistingServer` would happily reuse a stale workerd on 8787 —
 *     make sure the port is free before starting this suite.
 *
 * Rerun safety: the sign-in address is fixed by .dev.vars
 * AUTH_ALLOWED_EMAILS (e2e@example.com — run-unique addresses would be
 * refused by the allowlist), so beforeAll/afterAll wipe ALL rows for that
 * address AND for the refusal test's stranger@example.com (child tables
 * first) instead of keying on a per-run id.
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type BrowserContext, expect, test } from "@playwright/test";
import { waitForTurnstileToken } from "./turnstile";

const REPO_ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const WRANGLER_BIN = join(REPO_ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const D1_DATABASE = "fabaluna-db";

// ---------------------------------------------------------------------------
// Fixed test identity (allowlisted in .dev.vars)
// ---------------------------------------------------------------------------

const EMAIL = "e2e@example.com";
const EMAIL_LITERAL = `'${EMAIL}'`;

/** The refusal test's non-allowlisted address (NOT in .dev.vars). */
const STRANGER_EMAIL = "stranger@example.com";
const STRANGER_EMAIL_LITERAL = `'${STRANGER_EMAIL}'`;

/** Prefix the magic-link plugin puts before the token in verification.identifier. */
const IDENTIFIER_PREFIX = "magic-link:";
/** The sign-in form's fixed post-verify landing page (design decision 1). */
const CALLBACK_URL = "/en/account";
/** The localized sign-in page (task 3.1). */
const SIGNIN_PAGE = "/en/signin";

// ---------------------------------------------------------------------------
// Helpers (same pattern as e2e/revalidate.spec.ts)
// ---------------------------------------------------------------------------

type D1Result = { results: Array<Record<string, unknown>>; success: boolean };

/**
 * Run ';'-separated statements against the LOCAL D1 database via the
 * repo-local wrangler bin. Same flags as e2e/revalidate.spec.ts, verified
 * against `wrangler d1 execute --help` (wrangler 4.168.0): --command takes
 * multiple queries, --json prints pure JSON, --local targets the
 * .wrangler/state/v3 emulation the preview server also reads.
 */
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

/** Scalar SELECT helper: run one statement and return the first result value. */
function d1Scalar(sql: string): unknown {
	const [entry] = d1(sql);
	const [row] = entry.results;
	return row?.[Object.keys(row ?? { v: null })[0]] ?? null;
}

/** Rows for an address in each auth table (child tables included). */
function countRows(emailLiteral: string): {
	verification: unknown;
	session: unknown;
	account: unknown;
	user: unknown;
} {
	const verification = d1Scalar(
		// The email is in the row's JSON `value`, not in the identifier.
		`SELECT COUNT(*) FROM verification WHERE json_extract(value, '$.email') = ${emailLiteral};`,
	);
	const session = d1Scalar(
		`SELECT COUNT(*) FROM session WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
	);
	const account = d1Scalar(
		`SELECT COUNT(*) FROM account WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
	);
	const user = d1Scalar(`SELECT COUNT(*) FROM user WHERE email = ${emailLiteral};`);
	return { verification, session, account, user };
}

/** Delete every auth row for the address, child tables first (FK order). */
function deleteRows(emailLiteral: string): void {
	d1(
		[
			`DELETE FROM verification WHERE json_extract(value, '$.email') = ${emailLiteral};`,
			`DELETE FROM session WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
			`DELETE FROM account WHERE user_id IN (SELECT id FROM user WHERE email = ${emailLiteral});`,
			`DELETE FROM user WHERE email = ${emailLiteral};`,
		].join("\n"),
	);
}

/** Every address this suite owns rows for (allowlisted flow + refusal). */
const EMAIL_LITERALS = [EMAIL_LITERAL, STRANGER_EMAIL_LITERAL] as const;

test.describe.configure({ mode: "serial" });

// ---------------------------------------------------------------------------
// Shared state across the serial tests (same worker, ordered execution)
// ---------------------------------------------------------------------------

/** The verification token extracted from D1 in test 1, consumed in tests 2–3. */
let magicToken: string | null = null;

/** Full verify URL as the plugin builds it into the "email". */
function verifyUrl(): string {
	const url = new URL("/api/auth/magic-link/verify", "http://localhost:8787");
	url.searchParams.set("token", magicToken ?? "");
	url.searchParams.set("callbackURL", CALLBACK_URL);
	return url.toString();
}

/**
 * Session cookie state captured after the successful verify (test 2), so the
 * sign-out test (test 4) can start from the same signed-in context — each
 * Playwright test gets a fresh browser context by default.
 */
let signedInState: Awaited<ReturnType<BrowserContext["storageState"]>> | null = null;

/**
 * The exact visible status text of the allowlisted test 1 (captured there),
 * so the refusal test can assert byte-for-byte the SAME neutral response.
 */
let neutralStatus: string | null = null;

// ---------------------------------------------------------------------------
// Fixture: clean slate for the fixed address, verified
// ---------------------------------------------------------------------------

test.beforeAll(() => {
	// Leftovers from crashed runs would make "the row created by THIS run"
	// ambiguous (ORDER BY created_at could pick a stale token), so wipe first
	// — the allowlisted address AND the refusal test's stranger.
	for (const emailLiteral of EMAIL_LITERALS) {
		deleteRows(emailLiteral);
		const counts = countRows(emailLiteral);
		expect(counts.verification).toBe(0);
		expect(counts.session).toBe(0);
		expect(counts.account).toBe(0);
		expect(counts.user).toBe(0);
	}
});

test.afterAll(() => {
	// Wipe everything the flow created for BOTH addresses: verification
	// (already consumed by the verify call, but a run that failed early may
	// leave one), then session, account and user rows — child tables first.
	// Verify all counts are 0.
	for (const emailLiteral of EMAIL_LITERALS) {
		deleteRows(emailLiteral);
		const counts = countRows(emailLiteral);
		expect(counts.verification).toBe(0);
		expect(counts.session).toBe(0);
		expect(counts.account).toBe(0);
		expect(counts.user).toBe(0);
	}
});

// ---------------------------------------------------------------------------
// The flow
// ---------------------------------------------------------------------------

test("requesting a sign-in link creates a verification row in D1", async ({ page }) => {
	// Drive the REAL localized form: a same-origin browser fetch, so the
	// Origin header better-auth's CSRF check needs is the browser's own.
	await page.goto(SIGNIN_PAGE);
	await expect(page).toHaveTitle(/Sign in/);
	await page.getByLabel("Email").fill(EMAIL);
	await waitForTurnstileToken(page);
	await page.getByRole("button", { name: "Send sign-in link" }).click();

	// Neutral status by design (never reveals allowlist membership). Capture
	// the exact text: the refusal test asserts the SAME visible response.
	await expect(page.getByRole("status")).toContainText("a link is on its way");
	neutralStatus = await page.getByRole("status").textContent();

	// The sender ran (allowlisted address + NEXTJS_ENV=development → console
	// log) and the plugin stored the verification row BEFORE answering, so
	// this poll should usually succeed on the first read — but the Worker may
	// commit asynchronously relative to our out-of-band wrangler process.
	let polls = 0;
	await expect
		.poll(
			() => {
				polls += 1;
				const identifier = d1Scalar(
					`SELECT identifier FROM verification
					 WHERE identifier LIKE 'magic-link:%'
					   AND json_extract(value, '$.email') = ${EMAIL_LITERAL}
					 ORDER BY created_at DESC LIMIT 1;`,
				);
				magicToken =
					typeof identifier === "string" && identifier.startsWith(IDENTIFIER_PREFIX)
						? identifier.slice(IDENTIFIER_PREFIX.length)
						: null;
				return magicToken === null ? "pending" : "stored";
			},
			{ timeout: 30_000, intervals: [500] },
		)
		.toBe("stored");

	// Spike evidence for the report: how many D1 reads until the row showed up.
	console.log(`[signin] verification row visible after ${polls} D1 poll(s)`);
	expect(magicToken).toMatch(/^[a-zA-Z]{32}$/);
});

test("opening the link signs in and lands on the account area", async ({ page }) => {
	expect(magicToken).not.toBeNull();

	// GET /api/auth/magic-link/verify?token=…&callbackURL=/en/account: the
	// plugin consumes the row, sets the session cookie and 302s to the
	// callback (the account area of the signing language, decision 1).
	const response = await page.goto(verifyUrl());
	expect(response?.status()).toBe(200); // final response after the redirect

	await expect(page).toHaveURL(/\/en\/account$/); // no error= query params
	await expect(page.getByRole("heading", { level: 1, name: "Your account" })).toBeVisible();
	// The signed-in branch: the email shows, the sign-in prompt does not.
	await expect(page.getByText(EMAIL)).toBeVisible();
	await expect(page.getByText("Sign in to see your favorites")).not.toBeVisible();

	// Cookie jar snapshot for the sign-out test (fresh context per test).
	signedInState = await page.context().storageState();
});

test("reusing the link is refused", async ({ browser }) => {
	expect(magicToken).not.toBeNull();
	expect(signedInState).not.toBeNull();

	// A brand-new context has no cookies: exactly what an attacker (or a
	// careless double-click) replaying the link looks like.
	const fresh = await browser.newContext();
	const freshPage = await fresh.newPage();
	const response = await freshPage.goto(verifyUrl());

	// Single-use tokens: consumeVerificationValue finds no row and the plugin
	// redirectWithError("INVALID_TOKEN")s to the callback URL — the refusal
	// surfaces as a redirect to /en/account with error params, NOT an error
	// page, and NO session cookie is set.
	console.log(`[signin] reuse landed on ${freshPage.url()} (HTTP ${response?.status()})`);
	await expect(freshPage).toHaveURL(/\/en\/account\?/);
	await expect(freshPage).toHaveURL(/error=INVALID_TOKEN/);
	// The anonymous account page renders the sign-in prompt, no user data.
	await expect(freshPage.getByText("Sign in to see your favorites")).toBeVisible();

	// And the API agrees: no session exists in this context.
	const session = await fresh.request.get("/api/auth/get-session");
	expect(session.status()).toBe(200);
	expect(await session.json()).toBeNull();

	// The REAL session from test 2 must be untouched by the replay: probe it
	// through the captured signed-in cookie jar (the per-test `request`
	// fixture would always be anonymous — it never saw the sign-in).
	const original = await browser.newContext({ storageState: signedInState ?? undefined });
	const stillIn = await original.request.get("/api/auth/get-session");
	expect(stillIn.status()).toBe(200);
	expect(await stillIn.json()).not.toBeNull();
	await original.close();

	await fresh.close();
});

test("signing out loses access to the account area", async ({ browser }) => {
	expect(signedInState).not.toBeNull();

	// Re-enter the signed-in state of the original flow via the captured
	// cookie jar (tests run in isolated contexts).
	const context = await browser.newContext({ storageState: signedInState ?? undefined });
	const page = await context.newPage();

	await page.goto("/en/account");
	await expect(page.getByText(EMAIL)).toBeVisible();

	await page.getByRole("button", { name: "Sign out" }).click();

	// The button POSTs /api/auth/sign-out and reloads; the server component
	// then renders its signed-out branch (the sign-in prompt, no email).
	await expect(page.getByText("Sign in to see your favorites")).toBeVisible();
	await expect(page.getByText(EMAIL)).not.toBeVisible();

	// Cookie cleared server-side: the session API no longer knows us.
	const session = await context.request.get("/api/auth/get-session");
	expect(session.status()).toBe(200);
	expect(await session.json()).toBeNull();

	await context.close();
});

// ---------------------------------------------------------------------------
// Test 5: the allowlist refusal path (audit D-m6)
// ---------------------------------------------------------------------------

test("a non-allowlisted address gets the neutral status and no access", async ({
	page,
	browser,
}) => {
	// Rate limit: the plugin limiter is relaxed to 20 per 60 s in development
	// (src/lib/auth/server.ts), so this extra POST + verify GET cannot exhaust
	// the budget.
	expect(neutralStatus).not.toBeNull();

	// Drive the REAL form with an address the .dev.vars allowlist does not
	// contain — same-origin fetch, exactly like the allowlisted test 1.
	await page.goto(SIGNIN_PAGE);
	await page.getByLabel("Email").fill(STRANGER_EMAIL);
	await waitForTurnstileToken(page);
	await page.getByRole("button", { name: "Send sign-in link" }).click();

	// Response identity: the refusal must be indistinguishable from the
	// allowlisted flow — the SAME neutral check-your-inbox text.
	await expect(page.getByRole("status")).toHaveText(neutralStatus ?? "");

	// Storage reality (better-auth 1.7.28, dist/plugins/magic-link/index.mjs):
	// the plugin creates its verification row BEFORE calling sendMagicLink,
	// and OUR sender is where the allowlist gate lives (src/lib/auth/
	// magic-link.ts) — so an undelivered verification row exists for the
	// stranger while nothing is ever emailed. Poll it out of D1 (same
	// technique as test 1): its existence is not an access grant, and the
	// verify attempt below proves it is worthless.
	let strangerToken: string | null = null;
	await expect
		.poll(() => {
			const identifier = d1Scalar(
				`SELECT identifier FROM verification
				 WHERE identifier LIKE 'magic-link:%'
				   AND json_extract(value, '$.email') = ${STRANGER_EMAIL_LITERAL}
				 ORDER BY created_at DESC LIMIT 1;`,
			);
			strangerToken =
				typeof identifier === "string" && identifier.startsWith(IDENTIFIER_PREFIX)
					? identifier.slice(IDENTIFIER_PREFIX.length)
					: null;
			return strangerToken === null ? "pending" : "stored";
		})
		.toBe("stored");
	expect(strangerToken).toMatch(/^[a-zA-Z]{32}$/);

	// No rows that would mean access: the refusal created NO user, and
	// therefore no session/account either (the verification row alone grants
	// nothing — that is exactly what the verify attempt pins).
	const counts = countRows(STRANGER_EMAIL_LITERAL);
	expect(counts.user).toBe(0);
	expect(counts.session).toBe(0);
	expect(counts.account).toBe(0);

	// Attack the undelivered link the only way an attacker could — read the
	// token out of D1 and open the verify URL in a brand-new cookie-less
	// context: the user.create hook throws APIError("FORBIDDEN") and the
	// plugin redirectWithError("email_not_allowed")s to the callback, WITHOUT
	// setting a session cookie and WITHOUT creating the user row.
	const fresh = await browser.newContext();
	const freshPage = await fresh.newPage();
	const url = new URL("/api/auth/magic-link/verify", "http://localhost:8787");
	url.searchParams.set("token", strangerToken ?? "");
	url.searchParams.set("callbackURL", CALLBACK_URL);
	const response = await freshPage.goto(url.toString());
	console.log(`[signin] stranger verify landed on ${freshPage.url()} (HTTP ${response?.status()})`);
	await expect(freshPage).toHaveURL(/\/en\/account\?/);
	await expect(freshPage).toHaveURL(/error=email_not_allowed/);
	await expect(freshPage.getByText("Sign in to see your favorites")).toBeVisible();

	// And the API agrees: no session exists in this context.
	const session = await fresh.request.get("/api/auth/get-session");
	expect(session.status()).toBe(200);
	expect(await session.json()).toBeNull();
	await fresh.close();

	// Final zero-row state: the refused verify consumed the single-use row
	// and created nothing, so ALL four counts for the stranger are 0 again —
	// rerun safety, same as the allowlisted flow's fixtures.
	const after = countRows(STRANGER_EMAIL_LITERAL);
	expect(after.verification).toBe(0);
	expect(after.session).toBe(0);
	expect(after.account).toBe(0);
	expect(after.user).toBe(0);
});
