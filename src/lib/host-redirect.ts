/**
 * One canonical host (seo-discovery "Single canonical host", fix-site-review-
 * findings task 1.4). In production the same Worker is also reachable on its
 * `*.workers.dev` address (kept alive because the Paddle webhook destination
 * and one Google callback URI still point there). Every other path on that
 * host is answered with a permanent redirect to the canonical origin, so the
 * duplicate host neither splits signals nor sits outside the zone's WAF/TLS
 * settings. The www host is handled by a zone redirect rule (runbook).
 *
 * Pure and runtime-free so the Worker entry and tests share it.
 */

/** Paths that third-party services call on the alternate host. */
const EXEMPT_PREFIXES = ["/api/webhooks/", "/api/auth/callback/"] as const;

export function isExemptFromHostRedirect(pathname: string): boolean {
	return EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * The permanent redirect for a request that arrived on the alternate host, or
 * null when the request is served as is (other environments, the canonical
 * host, exempt provider callbacks, an unusable canonical origin).
 */
export function canonicalHostRedirect(
	request: Request,
	env: { DEPLOYMENT_ENV?: string; SITE_URL?: string },
): Response | null {
	if (env.DEPLOYMENT_ENV !== "production" || !env.SITE_URL) {
		return null;
	}
	const url = new URL(request.url);
	if (!url.hostname.endsWith(".workers.dev") || isExemptFromHostRedirect(url.pathname)) {
		return null;
	}
	let canonical: URL;
	try {
		canonical = new URL(env.SITE_URL);
	} catch {
		return null;
	}
	if (canonical.hostname === url.hostname) {
		return null;
	}
	return Response.redirect(`${canonical.origin}${url.pathname}${url.search}`, 301);
}
