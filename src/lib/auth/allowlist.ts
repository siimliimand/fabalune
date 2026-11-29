/**
 * Email allowlist for authentication — opt-in by secret presence
 * (launch-free-mvp design decision 2, the platform-foundation "Open sign-in
 * at launch" requirement).
 *
 * `AUTH_ALLOWED_EMAILS` is a comma-separated list of addresses. While the
 * secret IS configured, it is enforced in two places (both wired in
 * src/lib/auth/server.ts):
 *   1. the magic-link sender returns without sending for other addresses, so
 *      no email ever goes out to a stranger;
 *   2. database hooks refuse to create a user or a session for them, which
 *      also covers Google sign-in (no email of ours is involved there).
 *
 * While the secret is ABSENT — the launch posture, once bot protection and
 * rate limiting are in place (C11's server-side Turnstile on the send paths
 * plus the per-IP AUTH_LIMITER binding) — every address may sign in through
 * every method. Nothing opens early: staging and production keep their
 * secrets until the launch deploy removes production's, and the staging sweep
 * asserts its own is still set. Local dev/preview keep a list in `.dev.vars`
 * (e2e addresses), so local behaviour is unchanged.
 *
 * An empty-after-trim value counts as unconfigured (a secret that names
 * nobody is indistinguishable from no secret at all).
 */

/**
 * Check `email` against a comma-separated allowlist.
 *
 * List entries are trimmed and both sides are compared lowercased, so a list
 * like `"A@Example.com, Dev@Fabaluna.com "` matches mixed-case addresses. An
 * undefined, empty or whitespace-only list allows every address (open
 * sign-in); a configured list refuses every address not on it. An empty
 * ADDRESS is refused in both postures — it is not an address.
 */
export function isAllowedEmail(email: string, rawList: string | undefined): boolean {
	const normalized = email.trim().toLowerCase();
	if (normalized === "") {
		return false;
	}
	if (rawList === undefined || rawList.trim().length === 0) {
		return true;
	}
	return rawList
		.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.includes(normalized);
}
