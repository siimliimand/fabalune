/**
 * Real-token Turnstile validation (launch-free-mvp): solve the widget in a
 * real browser, then exercise the ACTUAL protected backend with the fresh
 * token — one successful POST to the magic-link endpoint, then the same
 * token replayed and rejected (tokens are single-use at siteverify).
 *
 *   pnpm exec tsx scripts/validate-turnstile.ts [https://fabaluna.com] [email]
 *
 * Exit 0 = the gate verifies real tokens and rejects replays. Exit 2 = the
 * widget did not auto-solve (interactive challenge) — open the page in a
 * real browser and finish the sign-in by hand instead. The email should NOT
 * be an allowlisted address (production before launch, staging always): a
 * verified token still sends no email to a stranger — the neutral 200
 * proves the CHALLENGE, not the send.
 */
import { chromium } from "@playwright/test";

const target = process.argv[2] ?? "https://fabaluna.com";
const email = process.argv[3] ?? "launch-sweep-stranger@example.com";
const pageUrl = `${target}/en/signin`;

const browser = await chromium.launch(
	process.env.TW_HEADLESS === "0"
		? { headless: false }
		: { channel: "chromium", args: ["--disable-blink-features=AutomationControlled"] },
);
try {
	const page = await browser.newPage();
	await page.goto(pageUrl, { waitUntil: "domcontentloaded" });

	// The widget injects the hidden input when it solves; managed widgets
	// usually auto-pass a real browser without interaction.
	const tokenField = page.locator('input[name="turnstileToken"]');
	// Headless runs get 25 s (managed widgets usually auto-solve a trusted
	// browser); TW_HEADLESS=0 opens a visible window so a human can click the
	// challenge — give that 3 minutes.
	const waitMs = process.env.TW_HEADLESS === "0" ? 180_000 : 25_000;
	try {
		await page.waitForFunction(
			() => {
				const field = document.querySelector<HTMLInputElement>('input[name="turnstileToken"]');
				return field !== null && field.value.length > 0;
			},
			{ timeout: waitMs, polling: 500 },
		);
	} catch {
		console.error(`widget did not auto-solve within ${waitMs / 1000} s at ${pageUrl}`);
		if (process.env.TW_HEADLESS === "0") {
			console.error(
				"The challenge stayed interactive — click it inside the opened window, or solve it in your own browser and finish the sign-in by hand.",
			);
		}
		process.exit(2);
	}
	const token = await tokenField.inputValue();
	console.log(`token solved: ${token.slice(0, 8)}… (${token.length} chars)`);

	async function sendMagicLink(replayedToken: string): Promise<number> {
		return page.evaluate(
			async ({ email, token }) => {
				const response = await fetch("/api/auth/sign-in/magic-link", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ email, callbackURL: "/en/account", turnstileToken: token }),
				});
				return response.status;
			},
			{ email, token: replayedToken },
		);
	}

	const first = await sendMagicLink(token);
	const replay = await sendMagicLink(token);
	console.log(`fresh token  → POST /api/auth/sign-in/magic-link: ${first}`);
	console.log(`replayed token → POST: ${replay}`);

	if (first !== 200) {
		console.error("FAIL: the backend rejected a freshly solved token");
		process.exit(1);
	}
	if (replay !== 400) {
		console.error("FAIL: a replayed token was not rejected (siteverify single-use broken)");
		process.exit(1);
	}
	console.log("PASS: siteverify accepts a real token once and rejects the replay");
} finally {
	await browser.close();
}
