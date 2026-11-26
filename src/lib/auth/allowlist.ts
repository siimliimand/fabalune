/**
 * Email allowlist for authentication (design decision 9).
 *
 * `AUTH_ALLOWED_EMAILS` is a comma-separated list of addresses that may sign
 * in. It is enforced in two places (both wired in src/lib/auth/server.ts):
 *   1. the magic-link sender returns without sending for other addresses, so
 *      no email ever goes out to a stranger;
 *   2. database hooks refuse to create a user or a session for them, which
 *      also covers Google sign-in (no email of ours is involved there).
 *
 * Fail-safe: an empty or unset list refuses everyone. Staging and production
 * set the variable with `wrangler secret put AUTH_ALLOWED_EMAILS`; local
 * dev/preview keep it in `.dev.vars`.
 */

/**
 * Check `email` against a comma-separated allowlist.
 *
 * List entries are trimmed and both sides are compared lowercased, so a list
 * like `"A@Example.com, Dev@Fabaluna.com "` matches mixed-case addresses. An
 * undefined or empty list refuses every address — the gate stays shut until
 * the variable is deliberately configured.
 */
export function isAllowedEmail(email: string, rawList: string | undefined): boolean {
	if (rawList === undefined || rawList.length === 0) {
		return false;
	}
	const normalized = email.trim().toLowerCase();
	if (normalized === "") {
		return false;
	}
	return rawList
		.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.includes(normalized);
}
