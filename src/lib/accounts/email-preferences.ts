/**
 * POST /api/email-preferences — the weekly-digest opt-in endpoint
 * (add-weekly-email task 2.1, design decision 1). The account page's
 * section POSTs the requested state; the server stamps `updated_at` and —
 * on off → on — clears `last_emailed_at`, so a returning user's next
 * digest covers what is new since they came back, not a backlog.
 *
 * - POST { weeklyOptIn: boolean } → 204 (the requested state is the truth,
 *   not a transition: replays and double-clicks are harmless).
 * - Anonymous → 401 (the UI renders a sign-in prompt).
 *
 * All logic lives here; the route file only wires real dependencies in (the
 * favorites/handleStream seam). Relative imports only: workers-runtime
 * tests exercise this module directly.
 */

import { z } from "zod";
import type { Db } from "../../db/client";
import { emailPreferences } from "../../db/schema";

export const emailPreferencesSchema = z.object({
	weeklyOptIn: z.boolean(),
});

export type EmailPreferencesDeps = {
	db: Db;
	/** The better-auth session's user id, resolved server-side; null = anonymous. */
	getSession: () => Promise<string | null>;
};

function jsonError(message: string, status: number): Response {
	return new Response(JSON.stringify({ error: message }), {
		status,
		headers: { "content-type": "application/json" },
	});
}

/**
 * POST /api/email-preferences — upsert the weekly opt-in with the server's
 * receive time. `weeklyOptIn: true` always clears `last_emailed_at` in the
 * same write (fresh opt-in and re-opt-in restart the digest window;
 * design decision 1); turning OFF leaves the stamp — it is inert while off
 * and cleared again on any future re-opt-in.
 */
export async function handleEmailPreferencesSave(
	request: Request,
	deps: EmailPreferencesDeps,
): Promise<Response> {
	const userId = await deps.getSession();
	if (userId === null) {
		return jsonError("sign in required", 401);
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return jsonError("unreadable body", 400);
	}
	const parsed = emailPreferencesSchema.safeParse(body);
	if (!parsed.success) {
		return jsonError("invalid preferences", 400);
	}

	const { weeklyOptIn } = parsed.data;
	const now = Date.now();
	// The pair is the PK: an upsert is idempotent, and `weeklyOptIn: true`
	// clears the stamp in the SAME write (design decision 1) — a re-opt-in
	// can never leave a stale window behind.
	await deps.db
		.insert(emailPreferences)
		.values({ userId, weeklyOptIn, updatedAt: now })
		.onConflictDoUpdate({
			target: emailPreferences.userId,
			set: weeklyOptIn
				? { weeklyOptIn, updatedAt: now, lastEmailedAt: null }
				: { weeklyOptIn, updatedAt: now },
		});
	return new Response(null, { status: 204 });
}
