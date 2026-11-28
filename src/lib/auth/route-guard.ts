/**
 * The auth route guard (add-free-accounts task 2.4, design decision 2) —
 * the wrapper that gives the accounts baseline's abuse protection real
 * teeth before better-auth sees anything:
 *
 * 1. RATE LIMIT — the Workers rate-limiting binding (`AUTH_LIMITER`,
 *    simple 30 requests / 60 s) keyed by `CF-Connecting-IP`, POSTs only
 *    (GETs are session reads and must never lock a page). Skipped when the
 *    binding is absent (local `next dev` has no bindings — fail-open so a
 *    config mistake cannot brick auth in dev) or in development
 *    (NEXTJS_ENV=development, the established relaxation). Exceeding
 *    answers 429.
 * 2. TURNSTILE — POSTs to the two sign-in send paths must carry a
 *    `turnstileToken` verified server-side (src/lib/auth/turnstile.ts)
 *    before the body — stripped of the token — is forwarded to the auth
 *    handler, so no email goes out without a challenge. Missing/invalid →
 *    400; better-auth never runs.
 *
 * Pure over `(request, deps)` with the auth handler injected, so the
 * workers tests exercise the exact production logic against Miniflare's
 * emulated binding and a stub handler. Relative imports only (the
 * in-workerd resolver ignores tsconfig paths).
 */

import { TURNSTILE_PROTECTED_PATHS, turnstileDecision, verifyTurnstile } from "./turnstile";

/** The Workers rate-limiting binding's shape (simple mode). */
export type RateLimiterBinding = {
	limit(input: { key: string }): Promise<{ success: boolean }>;
};

/** The env keys the guard reads (secrets/vars absent from the generated interface). */
export type AuthGuardEnv = {
	TURNSTILE_SECRET_KEY?: string;
	NEXTJS_ENV?: string;
};

export type AuthGuardDeps = {
	env: AuthGuardEnv;
	/** The real binding when configured; null elsewhere (skip the limiter). */
	limiter: RateLimiterBinding | null;
	/** The better-auth catch-all handler (or the tests' stub). */
	handler: (request: Request) => Promise<Response>;
	/** Injectable for the Turnstile siteverify call; defaults to global fetch. */
	fetchImpl?: typeof fetch;
};

/** The visitor IP for both the limiter key and siteverify's remoteip. */
function clientIp(request: Request): string {
	return request.headers.get("CF-Connecting-IP") ?? "unknown";
}

function jsonError(
	message: string,
	status: number,
	headers: Record<string, string> = {},
): Response {
	return new Response(JSON.stringify({ error: message }), {
		status,
		headers: { "content-type": "application/json", ...headers },
	});
}

/**
 * Guard one POST, then hand off to the auth handler. The request reaching
 * `deps.handler` is either the ORIGINAL request untouched (limiter passed,
 * path unprotected, or development skip) or a rebuilt one with the
 * `turnstileToken` field stripped — better-auth never sees the token.
 */
export async function handleAuthPost(request: Request, deps: AuthGuardDeps): Promise<Response> {
	const { NEXTJS_ENV } = deps.env;
	const development = NEXTJS_ENV === "development";

	// 1. Rate limit: every POST, keyed per IP. Binding absent or development
	//    → skip entirely (design decision 2: fail-open off-production only).
	if (deps.limiter !== null && !development) {
		const { success } = await deps.limiter.limit({ key: clientIp(request) });
		if (!success) {
			return jsonError("too many requests", 429, { "retry-after": "60" });
		}
	}

	// 2. Turnstile on the two send paths.
	const url = new URL(request.url);
	if (!development && TURNSTILE_PROTECTED_PATHS.includes(url.pathname)) {
		let body: unknown;
		try {
			body = await request.json();
		} catch {
			return jsonError("unreadable body", 400);
		}
		const token =
			typeof body === "object" && body !== null
				? (body as Record<string, unknown>).turnstileToken
				: undefined;
		const decision = turnstileDecision(deps.env, token);
		if (decision.action === "refuse") {
			return jsonError("challenge failed", 400);
		}
		if (decision.action === "verify") {
			const ok = await verifyTurnstile({
				secret: decision.secret,
				token: token as string,
				ip: clientIp(request),
				fetchImpl: deps.fetchImpl,
			});
			if (!ok) {
				return jsonError("challenge failed", 400);
			}
		}
		// Forward WITHOUT the token: better-auth's zod-free body handling
		// ignores unknown fields, but the token must not travel further than
		// the gate. The stale content-length of the original body must not
		// ride along — the rebuilt body is shorter.
		if (typeof body === "object" && body !== null && "turnstileToken" in body) {
			const { turnstileToken: _stripped, ...rest } = body as Record<string, unknown>;
			const headers = new Headers(request.headers);
			headers.delete("content-length");
			return deps.handler(
				new Request(request.url, {
					method: "POST",
					headers,
					body: JSON.stringify(rest),
				}),
			);
		}
	}

	return deps.handler(request);
}
