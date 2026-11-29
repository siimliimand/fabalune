import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * The Web Analytics token as the current render sees it, or undefined when
 * the beacon must not render (launch-free-mvp design decision 5).
 *
 * - Runtime Worker (dynamic render or ISR revalidation): the global
 *   Cloudflare context carries the real bindings, so the secret —
 *   `CLOUDFLARE_WEB_ANALYTICS_TOKEN`, set with `wrangler secret put` — comes
 *   through like every binding-backed value.
 * - Build-time prerender of static routes: `getCloudflareContext({
 *   async: true })` is the adapter's SSG-safe mode (it falls back to the
 *   wrangler dev proxy); CI's proxy has no such token, so static HTML bakes
 *   without a beacon.
 * - ANY context failure: the beacon is monitoring, never a page's job — a
 *   failure degrades to "no beacon", never breaks a render. The absence
 *   default is the pinned posture (plan §9: no trackers).
 */
export async function readAnalyticsToken(): Promise<string | undefined> {
	try {
		const { env } = await getCloudflareContext({ async: true });
		return (env as Cloudflare.Env & { CLOUDFLARE_WEB_ANALYTICS_TOKEN?: string })
			.CLOUDFLARE_WEB_ANALYTICS_TOKEN;
	} catch {
		return undefined;
	}
}
