/**
 * GET/POST /api/progress — server-side playback progress
 * (add-free-accounts task 2.2). Logic lives in `handleProgressSave`/
 * `handleProgressLoad` (src/lib/accounts/progress.ts); this file only wires
 * the real dependencies in — the stream/listen route seam.
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/db/client";
import { handleProgressLoad, handleProgressSave, type ProgressDeps } from "@/lib/accounts/progress";
import { configuredAuthUrl, refuseCrossOrigin } from "@/lib/auth/same-origin";
import { getAuth } from "@/lib/auth/server";

async function deps(request: Request): Promise<ProgressDeps> {
	const { env } = getCloudflareContext();
	return {
		db: getDb(),
		// Per-user limiter (wrangler DATA_LIMITER); skipped in `next dev`,
		// which has no bindings, like the other limiters.
		limiter: env.NEXTJS_ENV === "development" ? null : (env.DATA_LIMITER ?? null),
		getSession: async () => {
			// better-auth is constructed per request from the request's
			// environment (design decision 9); null means anonymous.
			const auth = getAuth(env);
			const session = await auth.api.getSession({ headers: request.headers });
			return session?.user?.id ?? null;
		},
	};
}

export async function GET(request: Request): Promise<Response> {
	return handleProgressLoad(new URL(request.url), await deps(request));
}

export async function POST(request: Request): Promise<Response> {
	// Same-origin gate first (harden-review-findings 2.1).
	const refused = refuseCrossOrigin(request, [configuredAuthUrl(getCloudflareContext().env)]);
	if (refused) {
		return refused;
	}
	return handleProgressSave(request, await deps(request));
}
