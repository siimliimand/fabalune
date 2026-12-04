/**
 * Task 9.6: the paid-audio stream, proved end-to-end in a REAL browser.
 *
 * One serial flow against the OpenNext preview Worker (playwright.config.ts
 * webServer: `pnpm preview`, port 8787). This suite is the desktop half of
 * site plan §6.5's playback proof ("/api/stream playing a private R2 file
 * ... including seeking"); the locked-screen iPhone half is tasks 12.1/12.2.
 *
 *   1. beforeAll cleans every auth row for the allowlisted address
 *      (child-first), signs e2e@example.com in by driving the real /signin
 *      form and polling the local D1 `verification` table for the magic-link
 *      token (the exact technique of e2e/signin.spec.ts — the token lives in
 *      `identifier` as "magic-link:<token>", verified against better-auth
 *      1.7.28 there), captures the signed-in cookie jar, then reads the user
 *      id and the seed asset ids from local D1;
 *   2. test A entitles the address (a subscriptions row inserted directly —
 *      the only content-adjacent row this file ever writes), opens
 *      /dev/stream-test, presses play on the PAID chapter's <audio> element
 *      and seeks forward. A journal of every /api/stream/<assetId> response
 *      proves the iPhone-blocking behaviour end-to-end: an initial playback
 *      request, then a fresh RANGE request answered 206 + Content-Range after
 *      the seek, with Accept-Ranges: bytes and Cache-Control: private on
 *      every streaming response;
 *   3. test B replays a FREE chapter through the REAL <audio> element in the
 *      signed-in browser (entitlement is irrelevant: free precedes auth): the
 *      endpoint answers 302 to `${PUBLIC_AUDIO_BASE_URL}/<r2Key>`, the browser
 *      follows the redirect on the media fetch, and the page's console must
 *      stay free of CSP refusals — the regression guard for the staging
 *      incident found 2026-11-26 (media-src 'self' silently blocked the
 *      cross-origin redirect target; next.config.ts now allows
 *      https://*.r2.dev). Wherever the redirect target actually serves audio
 *      (staging/production; locally .dev.vars keeps a same-origin placeholder
 *      that serves nothing), the test additionally pins the 200 from the
 *      target and REAL playback progress: currentTime advancing, !paused, a
 *      decoded duration;
 *   4. test C deletes the subscription row and replays the request with the
 *      SAME session cookies (a request context built from the page's
 *      storageState) — 403 {"error":"not entitled"};
 *   5. test D sends a cookie-less request — 401 {"error":"sign in required"};
 *   6. test E requests a FREE asset with redirects disabled — 302 to
 *      `${PUBLIC_AUDIO_BASE_URL}/<r2Key>` BEFORE auth is consulted.
 *
 * Content is NEVER re-inserted: the paid/free asset ids come from the seed
 * rows (scripts/seed.ts, slug seed-the-wonderful-wizard-of-oz; book
 * free_chapters defaults to 1, so chapter 2 is the paid one) via the same
 * wrangler --local D1 the preview server reads. Direct D1 writes are visible
 * to the server (proven by e2e/revalidate.spec.ts), but the commit may lag a
 * moment behind the out-of-band wrangler process, so entitlement flip-flops
 * are polled, not asserted cold.
 *
 * Autoplay: Chromium refuses play() without a user gesture, so this file's
 * Chromium launches with --autoplay-policy=no-user-gesture-required (scoped
 * to this spec via test.use, Chromium only — the other suites and engines
 * keep stock launches).
 *
 * Contract under test (src/lib/stream.ts, decision 11): 302 free BEFORE
 * auth → 401 signed-out → 403 not entitled → 200 no Range / 206 with Range,
 * with Accept-Ranges/ETag/Cache-Control: private on the streaming responses.
 *
 * Rerun safety: the address is fixed by .dev.vars AUTH_ALLOWED_EMAILS, so
 * beforeAll/afterAll wipe ALL rows for it (subscriptions by user or this
 * file's `e2e-sub-` namespace first, then the auth tables child-first); the
 * subscription's provider_sub_id carries a per-run suffix.
 *
 * NOTE on the full-suite run: e2e/signin.spec.ts drives the SAME fixed
 * address with the same wipe-then-sign-in pattern. If the two files were
 * scheduled in parallel workers (fullyParallel), one suite's cleanup could
 * pull the other's session out from under it. That hazard is prevented by
 * configuration, not by a manual flag: playwright.config.ts pins
 * `workers: 1` permanently (the race is documented there), so every suite
 * shares one serial worker and this file needs no other changes.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type BrowserContext, expect, test } from "@playwright/test";
import { waitForTurnstileToken } from "./turnstile";

const REPO_ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const WRANGLER_BIN = join(REPO_ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const D1_DATABASE = "fabaluna-db";
const BASE_URL = "http://localhost:8787";

// ---------------------------------------------------------------------------
// Fixed test identity (allowlisted in .dev.vars AUTH_ALLOWED_EMAILS)
// ---------------------------------------------------------------------------

const EMAIL = "e2e@example.com";
const EMAIL_LITERAL = `'${EMAIL}'`;

/** Prefix the magic-link plugin puts before the token in verification.identifier. */
const IDENTIFIER_PREFIX = "magic-link:";
/** The sign-in form's fixed post-verify landing page (same as signin.spec.ts). */
const CALLBACK_URL = "/en/account";

// Per-run subscription identity. subscriptions.provider_sub_id is the natural
// unique key (unique() in the schema), so a rerun deletes-then-inserts by it.
const RUN_SUFFIX = Date.now().toString(36);
const PROVIDER_SUB_ID = `e2e-sub-${RUN_SUFFIX}`;

// Seed content of scripts/seed.ts — queried, never re-inserted. The seed book
// keeps free_chapters at its default (1): chapter 1 is free, chapter 2 paid.
const BOOK_SLUG = "seed-the-wonderful-wizard-of-oz";
const PAID_CHAPTER_NUMBER = 2;
const FREE_CHAPTER_NUMBER = 1;

// ---------------------------------------------------------------------------
// Helpers (same pattern as e2e/revalidate.spec.ts / e2e/signin.spec.ts)
// ---------------------------------------------------------------------------

/** Single-quote escaping for SQL string literals. */
function sqlString(value: string): string {
	return `'${value.replaceAll("'", "''")}'`;
}

type D1Result = { results: Array<Record<string, unknown>>; success: boolean };

/**
 * Run ';'-separated statements against the LOCAL D1 database via the
 * repo-local wrangler bin (wrangler 4.168.0 flags verified in the sibling
 * specs): --command takes multiple queries, --json prints pure JSON, --local
 * targets the .wrangler/state/v3 emulation the preview server also reads.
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

/** Rows-returning SELECT helper for the asset-discovery join. */
function d1Rows(sql: string): Array<Record<string, unknown>> {
	const [entry] = d1(sql);
	return entry.results;
}

/**
 * Leftover rows for this suite's fixed identity, per table. The verification
 * count looks inside the row's JSON `value` (the email lives there, not in
 * the identifier — see signin.spec.ts); subscriptions are matched by this
 * file's `e2e-sub-` namespace or by the address's user id (rows may outlive
 * their user row: the schema has no foreign keys by design).
 */
function countLeftovers(): {
	subscriptions: unknown;
	verification: unknown;
	session: unknown;
	account: unknown;
	user: unknown;
} {
	const subscriptions = d1Scalar(
		`SELECT COUNT(*) FROM subscriptions
		 WHERE provider_sub_id LIKE 'e2e-sub-%'
		    OR user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL});`,
	);
	const verification = d1Scalar(
		`SELECT COUNT(*) FROM verification WHERE json_extract(value, '$.email') = ${EMAIL_LITERAL};`,
	);
	const session = d1Scalar(
		`SELECT COUNT(*) FROM session WHERE user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL});`,
	);
	const account = d1Scalar(
		`SELECT COUNT(*) FROM account WHERE user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL});`,
	);
	const user = d1Scalar(`SELECT COUNT(*) FROM user WHERE email = ${EMAIL_LITERAL};`);
	return { subscriptions, verification, session, account, user };
}

/** Delete this suite's subscription rows (referencing user rows first). */
function deleteSubscriptionRows(): void {
	d1(
		[
			`DELETE FROM subscriptions WHERE provider_sub_id LIKE 'e2e-sub-%';`,
			`DELETE FROM subscriptions WHERE user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL});`,
		].join("\n"),
	);
}

/** Delete every auth row for the address, child tables first (FK order). */
function deleteAuthRows(): void {
	d1(
		[
			`DELETE FROM verification WHERE json_extract(value, '$.email') = ${EMAIL_LITERAL};`,
			`DELETE FROM session WHERE user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL});`,
			`DELETE FROM account WHERE user_id IN (SELECT id FROM user WHERE email = ${EMAIL_LITERAL});`,
			`DELETE FROM user WHERE email = ${EMAIL_LITERAL};`,
		].join("\n"),
	);
}

/** Read PUBLIC_AUDIO_BASE_URL from .dev.vars (the free 302's target origin). */
function readPublicAudioBaseUrl(): string {
	try {
		const text = readFileSync(join(REPO_ROOT, ".dev.vars"), "utf8");
		const line = text
			.split("\n")
			.find((candidate) => candidate.trim().startsWith("PUBLIC_AUDIO_BASE_URL="));
		const value = line
			?.slice(line.indexOf("=") + 1)
			.trim()
			.replace(/^["']|["']$/g, "");
		if (value) {
			return value;
		}
	} catch {
		// .dev.vars is local-only; the documented default below is the fallback.
	}
	return "http://localhost:8787";
}

const PUBLIC_AUDIO_BASE = readPublicAudioBaseUrl();

/** Start offset of a Content-Range value like "bytes 123-456/8640828" (-1 if absent). */
function contentRangeStart(value: string | null): number {
	if (value === null || !value.startsWith("bytes ")) {
		return -1;
	}
	const dash = value.indexOf("-", "bytes ".length);
	return Number.parseInt(value.slice("bytes ".length, dash), 10);
}

// Chromium blocks media play() without a user gesture; this suite drives the
// element programmatically, so Chromium launches with the policy relaxed.
// Scoped to this file — the other suites keep stock Chromium — and to
// Chromium only: WebKit's MiniBrowser rejects Chromium flags outright (the
// launch itself crashes), and WebKit plays gesture-initiated media without
// any flag (the suite clicks the play button).
test.use({
	launchOptions: async ({ browserName }, use) => {
		await use(
			browserName === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] } : {},
		);
	},
});

test.describe.configure({ mode: "serial" });

// ---------------------------------------------------------------------------
// Shared state across the serial tests (same worker, ordered execution)
// ---------------------------------------------------------------------------

/** A ready seed audio asset, discovered from the local D1 seed rows. */
type SeedAsset = { assetId: string; r2Key: string; bytes: number; version: number };

/** The book's newest ready asset for one chapter number. */
function seedAsset(chapterNumber: number): SeedAsset {
	const [row] = d1Rows(
		`SELECT aa.id AS asset_id, aa.r2_key AS r2_key, aa.bytes AS bytes, aa.version AS version
		 FROM audio_assets aa
		 JOIN chapter_i18n ci ON ci.id = aa.chapter_i18n_id
		 JOIN chapters c ON c.id = ci.chapter_id
		 JOIN stories s ON s.id = c.story_id
		 JOIN story_i18n si ON si.story_id = s.id AND si.lang = 'en'
		 WHERE si.slug = ${sqlString(BOOK_SLUG)}
		   AND c.number = ${chapterNumber}
		   AND ci.lang = 'en'
		   AND aa.status = 'ready'
		 ORDER BY aa.version DESC
		 LIMIT 1;`,
	);
	expect(typeof row?.asset_id).toBe("string");
	expect(typeof row?.r2_key).toBe("string");
	expect(typeof row?.bytes).toBe("number");
	expect(typeof row?.version).toBe("number");
	return {
		assetId: String(row.asset_id),
		r2Key: String(row.r2_key),
		bytes: Number(row.bytes),
		version: Number(row.version),
	};
}

/** Cookie jar captured after the successful verify, reused by tests A and B. */
let signedInState: Awaited<ReturnType<BrowserContext["storageState"]>> | null = null;

/** The signed-in user's id in D1 (the subscriptions fixture points here). */
let userId: string | null = null;

/** Seed assets under test, discovered in beforeAll. */
let paidAsset: SeedAsset | null = null;
let freeAsset: SeedAsset | null = null;

// ---------------------------------------------------------------------------
// Fixture: clean slate for the fixed address, then one signed-in session
// ---------------------------------------------------------------------------

test.beforeAll(async ({ browser }) => {
	test.setTimeout(90_000); // sign-in + D1 polling; stay well off the 30s hook default

	// Leftovers from crashed runs (this suite's or signin.spec.ts's) would make
	// the sign-in and the entitlement state ambiguous — wipe first, verify zero.
	deleteSubscriptionRows();
	deleteAuthRows();
	const counts = countLeftovers();
	expect(counts.subscriptions).toBe(0);
	expect(counts.verification).toBe(0);
	expect(counts.session).toBe(0);
	expect(counts.account).toBe(0);
	expect(counts.user).toBe(0);

	// Sign in through the REAL form (same technique as e2e/signin.spec.ts): the
	// browser fetch carries the Origin header better-auth's CSRF check needs.
	// The localized surface /en/signin (the spike's /signin page is deleted —
	// add-free-accounts design decision 1).
	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto("/en/signin");
	await page.getByLabel("Email").fill(EMAIL);
	await waitForTurnstileToken(page);
	await page.getByRole("button", { name: "Send sign-in link" }).click();
	await expect(page.getByRole("status")).toContainText("a link is on its way");

	// The sender ran and the plugin stored the verification row BEFORE
	// answering; poll out the token (workerd may commit after our read).
	let magicToken: string | null = null;
	await expect
		.poll(() => {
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
		})
		.toBe("stored");
	expect(magicToken).toMatch(/^[a-zA-Z]{32}$/);

	// GET /api/auth/magic-link/verify?token=…&callbackURL=/en/account consumes
	// the row, sets the session cookie and 302s to the callback.
	const url = new URL("/api/auth/magic-link/verify", BASE_URL);
	url.searchParams.set("token", magicToken ?? "");
	url.searchParams.set("callbackURL", CALLBACK_URL);
	const response = await page.goto(url.toString());
	expect(response?.status()).toBe(200); // final response after the redirect
	await expect(page).toHaveURL(/\/en\/account$/);
	await expect(page.getByText(EMAIL)).toBeVisible();
	await expect(page.getByText("Sign in to see your favorites")).not.toBeVisible();
	signedInState = await context.storageState();
	await context.close();

	// The user row now exists (the verify created it); read its id, then
	// discover the seed assets under test.
	const id = d1Scalar(`SELECT id FROM user WHERE email = ${EMAIL_LITERAL};`);
	expect(typeof id).toBe("string");
	userId = String(id);
	paidAsset = seedAsset(PAID_CHAPTER_NUMBER);
	freeAsset = seedAsset(FREE_CHAPTER_NUMBER);
	console.log(
		`[stream] signed in as user ${userId}; paid asset ${paidAsset.assetId} (v${paidAsset.version}, ${paidAsset.bytes} bytes), free asset ${freeAsset.assetId}`,
	);
});

test.afterAll(() => {
	// Wipe everything the suite created: the subscriptions fixture, then the
	// auth rows for the address (child tables first). Verify all counts are 0.
	deleteSubscriptionRows();
	deleteAuthRows();
	const counts = countLeftovers();
	expect(counts.subscriptions).toBe(0);
	expect(counts.verification).toBe(0);
	expect(counts.session).toBe(0);
	expect(counts.account).toBe(0);
	expect(counts.user).toBe(0);
});

// ---------------------------------------------------------------------------
// Test A: entitled playback + seek — the range-streaming spike proof
// ---------------------------------------------------------------------------

test("an entitled user plays and seeks the paid chapter", async ({ browser, playwright }) => {
	test.slow(); // real media playback + a couple of polls; stay off the 30s default
	const paid = paidAsset;
	expect(signedInState).not.toBeNull();
	expect(userId).not.toBeNull();
	expect(paid).not.toBeNull();

	// --- Entitle the address: upsert this run's subscription row. The delete
	// first keeps a rerun within the same process safe (unique provider_sub_id).
	const now = Date.now();
	d1(
		[
			`DELETE FROM subscriptions WHERE provider_sub_id = ${sqlString(PROVIDER_SUB_ID)};`,
			`INSERT INTO subscriptions (id, user_id, provider, provider_sub_id, plan, status, current_period_end, last_event_at, updated_at) VALUES (${sqlString(PROVIDER_SUB_ID)}, ${sqlString(userId ?? "")}, 'paddle', ${sqlString(PROVIDER_SUB_ID)}, 'test', 'active', ${now + 3_600_000}, ${now}, ${now});`,
		].join("\n"),
	);
	expect(
		d1Scalar(
			`SELECT COUNT(*) FROM subscriptions WHERE provider_sub_id = ${sqlString(PROVIDER_SUB_ID)};`,
		),
	).toBe(1);

	// Probe the endpoint out-of-band (no Range header → the contract's 200 full
	// response) and poll until the fresh D1 row is visible to the SERVER, not
	// just to wrangler. This also pins the 200 shape (Accept-Ranges, ETag,
	// Cache-Control, Content-Type) on a request only an API client makes:
	// Chromium's own media fetches always carry a Range header, see below.
	const entitled = await playwright.request.newContext({
		baseURL: BASE_URL,
		storageState: signedInState ?? undefined,
	});
	let probeStatus = 0;
	let probeHeaders: Record<string, string> = {};
	await expect
		.poll(
			async () => {
				const response = await entitled.get(`/api/stream/${paid?.assetId}`);
				probeStatus = response.status();
				if (probeStatus === 200) {
					probeHeaders = response.headers();
				}
				return probeStatus;
			},
			{ timeout: 15_000, intervals: [500] },
		)
		.toBe(200);
	console.log(`[stream] probe headers: ${JSON.stringify(probeHeaders)}`);
	expect(probeHeaders["accept-ranges"]).toBe("bytes");
	expect(probeHeaders["cache-control"]).toBe("private, max-age=3600");
	expect(probeHeaders.etag).toBe(`"${paid?.assetId}-v${paid?.version}"`);
	expect(probeHeaders["content-type"]).toBe("audio/mpeg");
	// Content-Length is NOT asserted here: handleStream sets it (proven on the
	// Response object by tests/workers/stream.test.ts), but the live workerd
	// pipeline re-chunks the stream body (transfer-encoding: chunked) and the
	// header does not survive in transit.
	await entitled.dispose();

	// Real playback in the signed-in browser: the <audio> element issues the
	// media request itself (same-origin, so the session cookie rides along).
	const context = await browser.newContext({ storageState: signedInState ?? undefined });
	const page = await context.newPage();

	// Journal of every paid-asset media response: the status, the request's
	// Range header, the reply's Content-Range, and the "always" headers the
	// contract promises on 200/206.
	type MediaResponse = {
		status: number;
		range: string | null;
		contentRange: string | null;
		acceptRanges: string | null;
		cacheControl: string | null;
	};
	const media: MediaResponse[] = [];
	page.on("response", async (response) => {
		if (!response.url().includes(`/api/stream/${paid?.assetId}`)) {
			return;
		}
		media.push({
			status: response.status(),
			range: await response.request().headerValue("range"),
			contentRange: response.headers()["content-range"] ?? null,
			acceptRanges: response.headers()["accept-ranges"] ?? null,
			cacheControl: response.headers()["cache-control"] ?? null,
		});
	});

	await page.goto("/dev/stream-test");
	const audio = page.locator("section").filter({ hasText: "Paid chapter" }).locator("audio");
	await expect(audio).toHaveCount(1); // the seed rows for this case exist

	// press play: with the autoplay policy relaxed, play() resolves once
	// playback actually starts (and rejects NotAllowedError if ever blocked).
	await audio.evaluate((element) => (element as HTMLAudioElement).play());
	await expect
		.poll(() => (media.length > 0 ? "requested" : "waiting"), {
			timeout: 15_000,
			intervals: [250],
		})
		.toBe("requested");

	// SEEK forward past anything those first seconds of playback could have
	// buffered (the seed file is 12 min ≈ 8.6 MB; 480 s ≈ byte 5.7 M) — the
	// browser must then issue a fresh RANGE request, which is exactly the
	// behaviour an iPhone refuses to do without 206 support (site plan §6.5).
	const beforeSeek = media.length;
	await audio.evaluate((element) => {
		(element as HTMLAudioElement).currentTime = 480;
	});
	await expect
		.poll(
			() =>
				media
					.slice(beforeSeek)
					.some((entry) => entry.status === 206 && contentRangeStart(entry.contentRange) > 0)
					? "ranged"
					: "waiting",
			{ timeout: 15_000, intervals: [250] },
		)
		.toBe("ranged");

	// Spike evidence for the report: what the browser actually sent/received.
	console.log(`[stream] media responses: ${JSON.stringify(media)}`);

	// Every paid-asset exchange must be a streaming response carrying the
	// "always" headers, and at least one post-seek exchange must be a real 206
	// range. Reality notes for the report:
	//   - Chromium's FIRST media request already carries `Range: bytes=0-`, so
	//     even the initial fetch is answered 206 — the contract's bare 200
	//     lives at the probe above (an API request with no Range header).
	//   - WebKit (Safari's engine) does the §6.5 iPhone shape instead: its
	//     first real load carries NO Range header and is answered a bare 200,
	//     then 206s on seek. It also aborts an initial probe request, which
	//     the page reports as a status-0 response with no headers — transport
	//     noise, not an HTTP exchange with the Worker, so the assertions
	//     below apply to real (status > 0) responses only.
	const served = media.filter((entry) => entry.status > 0);
	expect(served.length).toBeGreaterThanOrEqual(2);
	for (const entry of served) {
		expect([200, 206]).toContain(entry.status);
		expect(entry.acceptRanges).toBe("bytes");
		expect(entry.cacheControl).toContain("private");
	}
	expect(
		served.some((entry) => entry.status === 206 && contentRangeStart(entry.contentRange) > 0),
	).toBe(true);

	await context.close();
});

// ---------------------------------------------------------------------------
// Test B: free-chapter playback through the CSP redirect — the regression guard
// ---------------------------------------------------------------------------

test("a free chapter plays through the CSP redirect to the public bucket", async ({ browser }) => {
	test.slow(); // real media fetch + polls; stay off the 30s default
	const free = freeAsset;
	expect(signedInState).not.toBeNull();
	expect(free).not.toBeNull();

	// Entitlement is irrelevant here (free precedes auth per decision 11), so
	// this test writes NO rows: it reuses the signed-in cookie jar from
	// beforeAll as-is and leaves nothing to clean up.
	const context = await browser.newContext({ storageState: signedInState ?? undefined });
	const page = await context.newPage();

	// The staging regression (found 2026-11-26) had exactly one symptom: a CSP
	// refusal in the console ("Refused to load media from https://…r2.dev/…
	// because it violates the following Content Security Policy directive:
	// media-src 'self'") while the 302 itself looked perfectly fine — so the
	// console journal around the whole playback attempt is the primary guard.
	const consoleViolations: string[] = [];
	page.on("console", (message) => {
		if (/Refused to load|Content Security Policy/.test(message.text())) {
			consoleViolations.push(message.text());
		}
	});

	// Journal of the two network hops a free chapter's media fetch makes: the
	// same-origin /api/stream request the <audio> element issues, and the
	// redirect target it must then be allowed to follow.
	type FreeMediaResponse = {
		status: number;
		url: string;
		contentType: string | null;
		location: string | null;
	};
	const freeMedia: FreeMediaResponse[] = [];
	page.on("response", (response) => {
		const url = response.url();
		const isStreamHop = url.includes(`/api/stream/${free?.assetId}`);
		const isRedirectTarget = url === `${PUBLIC_AUDIO_BASE}/${free?.r2Key}`;
		if (!isStreamHop && !isRedirectTarget) {
			return;
		}
		freeMedia.push({
			status: response.status(),
			url,
			contentType: response.headers()["content-type"] ?? null,
			location: response.headers().location ?? null,
		});
	});

	await page.goto("/dev/stream-test");
	const audio = page.locator("section").filter({ hasText: "Free chapter" }).locator("audio");
	await expect(audio).toHaveCount(1); // the seed rows for this case exist

	// press play. play()'s rejection (if any) is captured instead of thrown so
	// the network/console evidence below is always collected and asserted.
	let playRejection = "";
	await audio
		.evaluate((element) => (element as HTMLAudioElement).play())
		.catch((error: unknown) => {
			playRejection = error instanceof Error ? error.message : String(error);
		});

	// Both hops seen: the endpoint's 302 AND a response at its Location. A
	// CSP-blocked redirect never reaches the target, so the console violation
	// (and play()'s rejection) are settle signals too — without them a
	// regression would surface as an assertion against an empty journal
	// instead of the exact violation text.
	const bothHopsSeen = (): boolean => {
		const redirect = freeMedia.find((entry) => entry.status === 302);
		return redirect !== undefined && freeMedia.some((entry) => entry.url === redirect.location);
	};
	await expect
		.poll(
			() =>
				bothHopsSeen() || consoleViolations.length > 0 || playRejection !== ""
					? "settled"
					: "waiting",
			{ timeout: 15_000, intervals: [250] },
		)
		.toBe("settled");

	// Spike evidence for the report: what the browser actually saw.
	console.log(`[stream] free media responses: ${JSON.stringify(freeMedia)}`);

	// THE REGRESSION GUARD: not a single CSP refusal of any kind.
	expect(consoleViolations).toEqual([]);

	// The endpoint's 302 through the real browser, byte-exact (the same
	// Location test E pins out-of-band, now on the media path). Polled, not
	// asserted cold: WebKit can settle the guard above via play()'s rejection
	// a beat before the 302 response event is journaled.
	let redirect: FreeMediaResponse | undefined;
	await expect
		.poll(
			() => {
				redirect = freeMedia.find((entry) => entry.status === 302);
				return redirect !== undefined ? "seen" : "waiting";
			},
			{ timeout: 10_000, intervals: [250] },
		)
		.toBe("seen");
	const location = redirect?.location ?? "";
	expect(location).toBe(`${PUBLIC_AUDIO_BASE}/${free?.r2Key}`);

	// And the target must be an origin the page's media-src permits — CSP
	// re-evaluates every redirect URL (that is exactly how staging went
	// wrong): same-origin ('self', the local placeholder) or the public
	// bucket's https://*.r2.dev. Any other host fails HERE, before it can
	// ship another silent free chapter.
	expect(location.startsWith(`${BASE_URL}/`) || /^https:\/\/[^/]+\.r2\.dev\//.test(location)).toBe(
		true,
	);

	// The media fetch followed the redirect: the target answered — journaled
	// by Chromium. WebKit's media engine aborts a failing target load WITHOUT
	// surfacing a page response event, so there the absence of a target entry
	// alone proves nothing; any CSP refusal would already have failed the
	// violations guard above, and play()'s rejection is the fetch outcome.
	// The branches below handle both shapes (target.status > 0 filters
	// WebKit's aborted status-0 probe entries).
	const target = freeMedia.find((entry) => entry.url === location && entry.status > 0);

	if (target !== undefined && target.status === 200 && target.contentType?.startsWith("audio/")) {
		// The public bucket actually served the redirect (staging/production,
		// or a local .dev.vars with the real bucket URL): the permitted-origin
		// pin above already forces a cross-origin target to be https://*.r2.dev,
		// exactly what next.config.ts allows. Now prove the redirect PLAYS:
		// currentTime may only advance if the browser fetched and decoded the
		// media THROUGH the 302 under the CSP in force.
		const currentTime = (): Promise<number> =>
			audio.evaluate((element) => (element as HTMLAudioElement).currentTime);
		await expect
			.poll(
				async () => {
					const first = await currentTime();
					await page.waitForTimeout(200); // two samples > 100 ms apart
					const second = await currentTime();
					return second > first && second > 0 ? "progressing" : "waiting";
				},
				{ timeout: 20_000, intervals: [250] },
			)
			.toBe("progressing");

		// The element agrees: actively playing, with metadata decoded (duration
		// is NaN until the header parses — the assertion fails loudly then).
		const elementState = await audio.evaluate((element) => {
			const media = element as HTMLAudioElement;
			return { paused: media.paused, duration: media.duration };
		});
		expect(elementState.paused).toBe(false);
		expect(elementState.duration).toBeGreaterThan(0);
		expect(playRejection).toBe("");
	} else {
		// The local emulation placeholder (documented in .dev.vars): the 302
		// points back at this same origin, where no route serves <r2Key>, so
		// the redirect is followed but cannot play. Pin the whole observable
		// chain anyway — the browser followed the 302 to the target and the
		// browser reported the fetch outcome (Chromium: the journaled 404;
		// WebKit: play()'s rejection, its engine surfaces no response event
		// for the aborted load) instead of any CSP refusal, and play()
		// surfaced the failure rather than a silent element: precisely the
		// parts of this flow staging got wrong.
		if (target !== undefined) {
			expect(target.status).toBe(404); // no route serves <r2Key> on the placeholder
		}
		await expect.poll(() => playRejection, { timeout: 10_000, intervals: [250] }).not.toBe(""); // play() rejects — no silent ghost playback
	}

	await context.close();
});

// ---------------------------------------------------------------------------
// Test C: same session, no subscription → 403
// ---------------------------------------------------------------------------

test("a signed-in user without a subscription gets 403", async ({ playwright }) => {
	const paid = paidAsset;
	expect(signedInState).not.toBeNull();
	expect(paid).not.toBeNull();

	// Revoke entitlement: every subscription row of this address's user is gone.
	deleteSubscriptionRows();
	expect(countLeftovers().subscriptions).toBe(0);

	// The per-test `request` fixture never saw the sign-in, so build a request
	// context from the signed-in cookie jar instead (cookies ride along).
	const api = await playwright.request.newContext({
		baseURL: BASE_URL,
		storageState: signedInState ?? undefined,
	});
	let status = 0;
	let body = "";
	await expect
		.poll(
			async () => {
				const response = await api.get(`/api/stream/${paid?.assetId}`);
				status = response.status();
				body = await response.text();
				return status;
			},
			{ timeout: 15_000, intervals: [500] },
		)
		.toBe(403);
	await api.dispose();
	expect(status).toBe(403);
	expect(body).toBe('{"error":"not entitled"}');
});

// ---------------------------------------------------------------------------
// Test D: signed out → 401
// ---------------------------------------------------------------------------

test("a signed-out request gets 401", async ({ request }) => {
	const paid = paidAsset;
	expect(paid).not.toBeNull();

	// The plain per-test request fixture has no cookies at all.
	const response = await request.get(`/api/stream/${paid?.assetId}`);
	expect(response.status()).toBe(401);
	expect(await response.json()).toEqual({ error: "sign in required" });
});

// ---------------------------------------------------------------------------
// Test E: free asset redirects BEFORE auth (302, not followed)
// ---------------------------------------------------------------------------

test("a free chapter redirects to the public URL before auth", async ({ request }) => {
	const free = freeAsset;
	expect(free).not.toBeNull();

	// maxRedirects: 0 → the 302 comes back as-is (signed out is irrelevant:
	// free precedes auth per decision 11).
	const response = await request.get(`/api/stream/${free?.assetId}`, { maxRedirects: 0 });
	expect(response.status()).toBe(302);
	expect(response.headers().location).toBe(`${PUBLIC_AUDIO_BASE}/${free?.r2Key}`);
});
