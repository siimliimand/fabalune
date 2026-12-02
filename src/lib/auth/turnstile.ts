/**
 * The server-side Turnstile gate (add-free-accounts task 1.2, design
 * decision 2). Two pure decision points, both fail-closed off-dev:
 *
 * 1. `turnstileDecision` — what to do with one POST body that claims a
 *    widget token: skip (development — `next dev`/preview must work offline,
 *    the established NEXTJS_ENV relaxation), refuse (no token, or no secret
 *    configured outside development), or verify (secret + token present).
 * 2. `verifyTurnstile` — the siteverify call itself over an INJECTABLE
 *    fetch, so the unit tests pin every branch with no network. Any network
 *    failure or malformed answer counts as a failed challenge: an abuse
 *    gate that fails open on an outage is not a gate.
 *
 * The siteverify endpoint (developers.cloudflare.com/turnstile/get-started/
 * server-side-validation/) takes a form-encoded POST and answers
 * `{ success: boolean, "error-codes": string[] }`.
 *
 * Keys (design decision 2): dev, e2e and staging use Cloudflare's documented
 * always-pass dummy pair (site `1x00000000000000000000AA`, secret
 * `1x0000000000000000000000000000000AA`) until C13 provisions production's
 * real keys — the runbook records the launch step.
 *
 * No Next.js/Workers imports: this module is unit-tested in node like the
 * allowlist and the magic-link sender.
 */

/** The siteverify endpoint. Exported for the tests' assertion. */
export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** The bindings the gate reads (secrets/vars absent from the generated interface). */
type TurnstileEnvBindings = {
	TURNSTILE_SECRET_KEY?: string;
	NEXTJS_ENV?: string;
};

export type TurnstileEnv = {
	/** Better typed as unknown string record; the wrapper passes the request env. */
	[key: string]: unknown;
};

/** What the auth wrapper must do with the request's token. */
export type TurnstileDecision =
	| { action: "skip" }
	| { action: "refuse"; reason: string }
	| { action: "verify"; secret: string };

/**
 * The gate's decision for one request, given the environment and the
 * `turnstileToken` field of the (already parsed) body.
 *
 * - development (`.dev.vars` sets NEXTJS_ENV=development): skip entirely —
 *   the widget is not configured locally and no email actually sends.
 * - no token in the body: refuse (the form always carries one when the
 *   widget rendered; a scripted client skipping the challenge is exactly
 *   what the gate exists for).
 * - no secret outside development: refuse — fail-closed, the same posture
 *   as the sender's loud error, but silent here (a 400 leaks nothing).
 * - otherwise: verify the token against siteverify with the secret.
 */
export function turnstileDecision(env: TurnstileEnv, token: unknown): TurnstileDecision {
	const { TURNSTILE_SECRET_KEY, NEXTJS_ENV } = env as TurnstileEnv & TurnstileEnvBindings;

	if (NEXTJS_ENV === "development") {
		return { action: "skip" };
	}
	if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
		return { action: "refuse", reason: "missing turnstile token" };
	}
	if (typeof TURNSTILE_SECRET_KEY !== "string" || TURNSTILE_SECRET_KEY.length === 0) {
		return { action: "refuse", reason: "server not configured for sign-in" };
	}
	return { action: "verify", secret: TURNSTILE_SECRET_KEY };
}

export type TurnstileVerifyInput = {
	secret: string;
	token: string;
	/** The visitor's IP when known (siteverify's optional `remoteip`). */
	ip?: string;
	/** Injectable for tests; defaults to global fetch. */
	fetchImpl?: typeof fetch;
	/**
	 * The hostname the request arrived on. When given and siteverify's
	 * answer names a `hostname`, the two must match — a token solved on
	 * another site using our (public) site key is refused. Skipped for
	 * Cloudflare's documented test secrets, whose answers always say
	 * "example.com".
	 */
	expectedHostname?: string;
};

/**
 * Cloudflare's documented dummy secrets (always-pass `1x…AA`, always-fail
 * `2x…AA`, token-spent `3x…AA`). Their siteverify answers carry the fixed
 * hostname "example.com", so the hostname binding cannot apply to them.
 */
export function isTurnstileTestSecret(secret: string): boolean {
	return /^[123]x0{31}AA$/.test(secret);
}

/**
 * Verify one token against siteverify. True only on an explicit
 * `{ success: true }`; network errors, non-200s and malformed bodies all
 * count as a failed challenge (fail-closed).
 */
export async function verifyTurnstile(input: TurnstileVerifyInput): Promise<boolean> {
	const doFetch = input.fetchImpl ?? fetch;
	const form = new FormData();
	form.set("secret", input.secret);
	form.set("response", input.token);
	if (input.ip) {
		form.set("remoteip", input.ip);
	}
	let response: Response;
	try {
		response = await doFetch(TURNSTILE_VERIFY_URL, { method: "POST", body: form });
	} catch {
		return false;
	}
	if (!response.ok) {
		return false;
	}
	let data: unknown;
	try {
		data = await response.json();
	} catch {
		return false;
	}
	if (
		typeof data !== "object" ||
		data === null ||
		(data as { success?: unknown }).success !== true
	) {
		return false;
	}
	const hostname = (data as { hostname?: unknown }).hostname;
	if (
		input.expectedHostname !== undefined &&
		!isTurnstileTestSecret(input.secret) &&
		(typeof hostname !== "string" ||
			hostname.toLowerCase() !== input.expectedHostname.toLowerCase())
	) {
		// Fail closed: a token minted for another hostname is not ours, and a
		// response that names no hostname cannot be shown to be ours.
		return false;
	}
	return true;
}

/**
 * The paths whose POSTs the gate protects (design decision 2) — the two
 * better-auth endpoints that cause work an outsider can weaponize: a
 * magic-link email send and the start of an OAuth redirect.
 */
export const TURNSTILE_PROTECTED_PATHS = [
	"/api/auth/sign-in/magic-link",
	"/api/auth/sign-in/social",
];
