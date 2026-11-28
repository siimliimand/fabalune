/**
 * Better Auth catch-all handler (design decision 9) with the C11 abuse
 * guard (add-free-accounts task 2.4, design decision 2): every /api/auth/*
 * route is served by a per-request auth instance built from this request's
 * bindings, and every POST first passes the guard — the AUTH_LIMITER rate
 * limit (30/60 s per IP) and the Turnstile gate on the two sign-in send
 * paths. GETs pass through untouched (session reads must never lock).
 *
 * The auth object is never cached at module scope — the D1 binding exists
 * only inside a request context. The guard's logic lives in
 * src/lib/auth/route-guard.ts (workers-tested against Miniflare's emulated
 * binding); this file only wires real dependencies in.
 *
 * Endpoints exposed here (paths verified against the better-auth 1.7.28
 * source; the basePath defaults to /api/auth):
 *   POST /api/auth/sign-in/magic-link    — magic-link plugin (Turnstile)
 *   GET  /api/auth/magic-link/verify     — magic-link plugin
 *   POST /api/auth/sign-in/social        — Google (Turnstile)
 *   POST /api/auth/sign-out
 *   GET  /api/auth/get-session
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { type AuthGuardDeps, type AuthGuardEnv, handleAuthPost } from "@/lib/auth/route-guard";
import { getAuth } from "@/lib/auth/server";

export async function GET(request: Request): Promise<Response> {
	// Sync request context is valid in route handlers (see src/db/client.ts).
	const auth = getAuth(getCloudflareContext().env);
	return auth.handler(request);
}

export async function POST(request: Request): Promise<Response> {
	const { env } = getCloudflareContext();
	const auth = getAuth(env);

	const deps: AuthGuardDeps = {
		// The gate reads TURNSTILE_SECRET_KEY (a runtime secret on staging/
		// production, a .dev.vars var locally) and NEXTJS_ENV off the same env.
		env: env as CloudflareEnv & AuthGuardEnv,
		// The rate-limiting binding exists on Workers with the wrangler
		// config; absent locally in `next dev` (no bindings) — the guard
		// skips it, fail-open off-production by design.
		limiter: env.AUTH_LIMITER ?? null,
		handler: (guarded) => auth.handler(guarded),
	};

	return handleAuthPost(request, deps);
}
