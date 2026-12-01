/**
 * The shared same-origin gate for state-changing first-party endpoints
 * (harden-review-findings task 2.1): account deletion, favorites, progress,
 * email preferences and the listen beacon. SameSite=Lax session cookies
 * already keep cross-site POSTs anonymous in current browsers; this check
 * is the second, explicit layer, so a browser quirk or a sibling subdomain
 * (same-SITE, not same-origin) cannot drive a signed-in user's state.
 *
 * The rule:
 *   1. `Sec-Fetch-Site` present (every current browser, including
 *      `navigator.sendBeacon` and same-origin `fetch`) → accept ONLY
 *      `same-origin`. `same-site`, `cross-site` and `none` are refused.
 *   2. `Sec-Fetch-Site` absent (older browsers) → accept only when the
 *      `Origin` header equals the request's own origin or one of the
 *      configured origins (BETTER_AUTH_URL's). No Origin either → refuse:
 *      a non-browser client has no business on these endpoints, and a
 *      browser POST always carries Origin.
 *
 * Pure over `Request` (no Next.js/Workers imports) — unit-tested in node.
 */

import { jsonError } from "../http/json-error";

/** Origins derived from configured absolute URLs; malformed/empty entries are ignored. */
function originsOf(urls: ReadonlyArray<string | undefined>): string[] {
	const origins: string[] = [];
	for (const url of urls) {
		if (!url) {
			continue;
		}
		try {
			origins.push(new URL(url).origin);
		} catch {
			// A malformed configured URL simply contributes no origin.
		}
	}
	return origins;
}

/**
 * True when the request provably comes from this site's own pages.
 * `configuredUrls` — e.g. `[env.BETTER_AUTH_URL]` — widen the Origin
 * fallback to the deployment's canonical origin (a proxied request.url may
 * differ from what the browser saw).
 */
export function isSameOriginRequest(
	request: Request,
	configuredUrls: ReadonlyArray<string | undefined> = [],
): boolean {
	const site = request.headers.get("sec-fetch-site");
	if (site !== null) {
		return site === "same-origin";
	}
	const origin = request.headers.get("origin");
	if (origin === null || origin === "null") {
		return false;
	}
	const allowed = [new URL(request.url).origin, ...originsOf(configuredUrls)];
	return allowed.includes(origin);
}

/**
 * The route-level form: null when the request may proceed, else the 403 to
 * answer. Route handlers call this BEFORE any session read or body parse.
 */
export function refuseCrossOrigin(
	request: Request,
	configuredUrls: ReadonlyArray<string | undefined> = [],
): Response | null {
	return isSameOriginRequest(request, configuredUrls)
		? null
		: jsonError("cross-origin request refused", 403);
}

/**
 * The deployment's canonical auth URL (a wrangler secret, absent from the
 * generated CloudflareEnv) — the configured origin the Origin fallback
 * accepts besides the request's own.
 */
export function configuredAuthUrl(env: object): string | undefined {
	const value = (env as { BETTER_AUTH_URL?: unknown }).BETTER_AUTH_URL;
	return typeof value === "string" ? value : undefined;
}
