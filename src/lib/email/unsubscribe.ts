/**
 * The one-step unsubscribe (add-weekly-email task 2.2, design decision 2):
 * following the digest's signed link turns the preference OFF — no session,
 * no confirm step — and the confirmation page renders (idempotent: a
 * repeated link visit flips an already-off preference and confirms again).
 *
 * All logic lives here; the route file (src/app/[lang]/unsubscribe/route.ts)
 * validates the language, reads the environment, verifies the token and
 * renders. Relative imports only: workers-runtime tests exercise this
 * module directly.
 */

import { eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { emailPreferences } from "../../db/schema";
import { verifyUnsubscribeToken } from "./unsubscribe-token";

export type UnsubscribeOutcome = { ok: true; userId: string } | { ok: false; reason: "invalid" };

/**
 * Flip the preference off for whoever holds the token. Works with no row
 * yet (insert an off row — the user existed when the token was minted;
 * deletion wipes preferences, making a ghost token harmless). The stamp is
 * left untouched: it is inert while off, and the endpoint upsert clears it
 * on any future re-opt-in.
 */
export async function unsubscribeByToken(
	db: Db,
	token: string,
	key: string,
): Promise<UnsubscribeOutcome> {
	const userId = await verifyUnsubscribeToken(token, key);
	if (userId === null) {
		return { ok: false, reason: "invalid" };
	}

	const now = Date.now();
	await db
		.insert(emailPreferences)
		.values({ userId, weeklyOptIn: false, updatedAt: now })
		.onConflictDoUpdate({
			target: emailPreferences.userId,
			set: { weeklyOptIn: false, updatedAt: now },
		});
	return { ok: true, userId };
}

/** Read the preference back — the sweep/e2e assertion helper and tests. */
export async function weeklyOptInOf(db: Db, userId: string): Promise<boolean | null> {
	const rows = await db
		.select({ weeklyOptIn: emailPreferences.weeklyOptIn })
		.from(emailPreferences)
		.where(eq(emailPreferences.userId, userId))
		.limit(1);
	return rows[0]?.weeklyOptIn ?? null;
}
