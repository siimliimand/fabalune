/**
 * Better Auth catch-all handler (design decision 9): every /api/auth/* route
 * is served by a per-request auth instance built from this request's bindings.
 * The auth object is never cached at module scope — the D1 binding exists only
 * inside a request context.
 *
 * Endpoints exposed here (paths verified against the better-auth 1.7.28
 * source; the basePath defaults to /api/auth):
 *   POST /api/auth/sign-in/magic-link    — magic-link plugin
 *   GET  /api/auth/magic-link/verify     — magic-link plugin
 *   POST /api/auth/sign-in/social        — Google, when credentials are set
 *   POST /api/auth/sign-out
 *   GET  /api/auth/get-session
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuth } from "@/lib/auth/server";

export async function GET(request: Request): Promise<Response> {
	// Sync request context is valid in route handlers (see src/db/client.ts).
	const auth = getAuth(getCloudflareContext().env);
	return auth.handler(request);
}

export async function POST(request: Request): Promise<Response> {
	const auth = getAuth(getCloudflareContext().env);
	return auth.handler(request);
}
