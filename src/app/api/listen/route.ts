/**
 * POST /api/listen — the player's listen-event beacon (add-listen-tracking
 * task 2.1). An insert-only endpoint: zod shape-validation, the user id
 * attached server-side from the better-auth session (never from the body),
 * one insert, 204. All logic lives in `handleListen`
 * (src/lib/analytics/ingest.ts); this file only wires the real dependencies
 * in — the same seam as the stream route.
 *
 * Fired with `navigator.sendBeacon` (design decision 6): the browser sends
 * it during page unload, so there is no response to wait for and playback
 * never waits on reporting.
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/db/client";
import { handleListen, type ListenDeps } from "@/lib/analytics/ingest";
import { configuredAuthUrl, refuseCrossOrigin } from "@/lib/auth/same-origin";
import { getAuth } from "@/lib/auth/server";

export async function POST(request: Request): Promise<Response> {
	// Sync request context is valid in route handlers (see src/db/client.ts).
	const { env } = getCloudflareContext();

	// Same-origin gate first (harden-review-findings 2.1): sendBeacon sends
	// `Sec-Fetch-Site: same-origin` (and Origin), so the player passes.
	const refused = refuseCrossOrigin(request, [configuredAuthUrl(env)]);
	if (refused) {
		return refused;
	}

	const deps: ListenDeps = {
		db: getDb(),
		// Per-IP limiter (wrangler.jsonc LISTEN_LIMITER). Absent binding
		// (`next dev`) or development → skipped: fail-open off-production,
		// the AUTH_LIMITER posture (src/lib/auth/route-guard.ts).
		limiter: env.NEXTJS_ENV === "development" ? null : (env.LISTEN_LIMITER ?? null),
		getSession: async () => {
			// better-auth is constructed per request from the request's
			// environment (design decision 9). Null means anonymous: the event
			// stores only the client's per-page-load session id.
			const auth = getAuth(env);
			const session = await auth.api.getSession({ headers: request.headers });
			return session?.user?.id ?? null;
		},
	};

	return handleListen(request, deps);
}
