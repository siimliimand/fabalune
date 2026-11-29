/**
 * The cookieless Web Analytics beacon (launch-free-mvp design decision 5).
 *
 * Posture (plan §7.8/§9): Cloudflare Web Analytics is the ONLY client-side
 * analytics the site will ever carry — cookieless by Cloudflare's design, no
 * other tracking scripts, no ad pixels. The beacon renders ONLY while its
 * token is configured (`CLOUDFLARE_WEB_ANALYTICS_TOKEN`, a wrangler secret):
 * absent token → this component renders nothing at all, so the pinned
 * default locally and in CI is zero beacon script tags and zero third-party
 * requests. The CSP whitelists the beacon's hosts unconditionally (headers
 * are build-time, the token is runtime), so the component — not the policy —
 * is the gate; the e2e suite pins the absence default.
 *
 * The private pages under the language layout (sign-in, account,
 * unsubscribe) carry the same cookieless beacon: simpler than per-page
 * exceptions and privacy-equivalent (no cookies, no profile, aggregate page
 * views only).
 *
 * ISR caveat: statically rendered pages read the token at RENDER time, so a
 * page rendered before the owner configured the token lacks the beacon until
 * its next revalidation — the runbook's provisioning step triggers a full
 * revalidation after setting the secret.
 */

/**
 * The token as the render found it (`undefined` = no beacon). Server
 * components read it with readAnalyticsToken (src/lib/analytics/
 * web-beacon.ts); keeping this component pure makes the absence/presence
 * pins unit-testable.
 */
export function AnalyticsBeacon({ token }: { token?: string }) {
	if (!token) {
		return null;
	}
	// Cloudflare's documented snippet: deferred loader script, the token as a
	// JSON payload attribute, anonymous CORS. React escapes the JSON payload
	// into the attribute; the browser decodes it back before the beacon reads it.
	return (
		<script
			defer
			src="https://static.cloudflareinsights.com/beacon.min.js"
			data-cf-beacon={JSON.stringify({ token })}
			crossOrigin="anonymous"
		/>
	);
}
