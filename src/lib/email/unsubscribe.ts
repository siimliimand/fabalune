/**
 * The digest's unsubscribe flip (add-weekly-email task 2.2; since
 * harden-review-findings 2.3 the browser confirms before the flip — the
 * route's POST carries both the confirmation form's submit and the RFC
 * 8058 mailbox one-click): a valid token turns the preference OFF with no
 * session, idempotently (a repeated flip of an already-off preference
 * succeeds again).
 *
 * All logic lives here; the route file (src/app/[lang]/unsubscribe/route.ts)
 * validates the language, reads the environment, verifies the token and
 * renders. Relative imports only: workers-runtime tests exercise this
 * module directly.
 */

import { eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { emailPreferences, user } from "../../db/schema";
import { verifyUnsubscribeToken } from "./unsubscribe-token";

export type UnsubscribeOutcome = { ok: true; userId: string } | { ok: false; reason: "invalid" };

/**
 * Flip the preference off for whoever holds the token. Works with no row
 * yet (insert an off row). A token whose user no longer exists (deleted
 * account) is a no-op that still answers ok — nothing is written, so a
 * ghost token can never resurrect a preference row for a wiped user, and
 * the page does not reveal whether the account exists. The stamp is left
 * untouched: it is inert while off, and the endpoint upsert clears it on
 * any future re-opt-in.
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

	const exists = await db.select({ id: user.id }).from(user).where(eq(user.id, userId)).limit(1);
	if (exists.length === 0) {
		return { ok: true, userId };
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
