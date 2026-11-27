import { getCloudflareContext } from "@opennextjs/cloudflare";

import { DEFAULT_SITE_URL, normalizeSiteUrl } from "./site-url";

/**
 * The site origin as an async server-side read (add-seo-base task 1.2,
 * design decision 1) — the SITE_URL value follows the PUBLIC_AUDIO_BASE_URL
 * provisioning (set in .dev.vars locally and per environment with
 * `wrangler secret put`; see docs/owner-runbook.md). A separate module from
 * the pure `site-url.ts` so unit tests and any client bundle never pull the
 * OpenNext runtime in.
 *
 * Valid in ISR contexts via `getCloudflareContext({ async: true })` — the
 * same contract as `getDbAsync` (src/db/client.ts). Fallbacks to the fixed
 * production constant when the value is unset — and when NO Cloudflare
 * context exists at all (build-time prerender of the fully static pages,
 * where the context is not provisioned): a canonical address composed from
 * the production origin is the safe default for SEO, and production sets the
 * value explicitly.
 */
export async function getSiteUrl(): Promise<string> {
	try {
		const { env } = await getCloudflareContext({ async: true });
		return (
			normalizeSiteUrl((env as Cloudflare.Env & { SITE_URL?: string }).SITE_URL) ?? DEFAULT_SITE_URL
		);
	} catch {
		// Build-time prerender (no request context): fail safe to production.
		return DEFAULT_SITE_URL;
	}
}
