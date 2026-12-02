/**
 * POST /api/account/delete — the transactional account wipe (add-free-accounts
 * task 2.3, design decision 5). Session-gated; refuses while a subscription
 * holds money (409, the UI tells the user to cancel first — the portal
 * itself arrives with C14); otherwise deletes EVERY row keyed by the user in
 * ONE `db.batch` (transactional on the D1 binding):
 *
 *   session, account, favorites, progress, email_preferences,
 *   listen_user_days, the user row, and the verification rows whose embedded
 *   JSON email matches case-insensitively (magic-link tokens store the
 *   address as typed in `verification.value`'s JSON — undelivered/expired
 *   rows would otherwise outlive the account).
 *
 * The user's remaining (ended) `subscriptions` rows are unlinked
 * (`user_id` → NULL) in the same batch: the provider record stays for
 * bookkeeping, the person does not.
 *
 * Raw listen events keep their aggregate honesty: `listen_events.user_id`
 * is set to NULL (identity gone, anonymous aggregates stay). This is the
 * standing rule (design decision 5's risk note): any change that adds a
 * per-user table adds its delete here in the same change.
 *
 * After the wipe the better-auth session rows are gone, so the session
 * cookie no longer resolves — the client signs out and redirects home.
 */

import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import {
	account,
	emailPreferences,
	favorites,
	listenEvents,
	listenUserDays,
	progress,
	session,
	subscriptions,
	user,
	verification,
} from "../../db/schema";
import { jsonError } from "../http/json-error";

/**
 * Subscription statuses that hold or promise money: deletion waits. A
 * `paused` subscription grants no entitlement (billing spec) but resumes
 * into charges at the provider, so it blocks too — the user cancels first.
 */
export const BLOCKING_STATUSES = ["active", "trialing", "past_due", "paused"] as const;

/**
 * Deletion needs a recent sign-in (accounts spec "Account deletion"): a
 * session older than this — e.g. a stolen or forgotten-open browser — cannot
 * wipe the account without a fresh sign-in.
 */
export const RECENT_SIGN_IN_MS = 15 * 60 * 1000;

export type DeleteAccountDeps = {
	db: Db;
	getSession: () => Promise<string | null>;
	/**
	 * When the current session was created (ms since epoch; better-auth's
	 * `session.createdAt`), or null when unknown. Unknown counts as stale
	 * (fail-closed).
	 */
	getSessionCreatedAt: () => Promise<number | null>;
	/** Clock override for tests; defaults to `Date.now()`. */
	now?: number;
};

/**
 * The wipe. Exported for the workers test's table-by-row assertions and for
 * a future admin tool; the route handler is the only caller in the app.
 */
export async function deleteAccountData(db: Db, userId: string): Promise<void> {
	// The email is needed BEFORE the user row goes: verification rows store
	// the address in their JSON value, not the user id.
	const [row] = await db
		.select({ email: user.email })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	const email = row?.email;

	await db.batch([
		// Children first (explicit, though session/account also cascade), then
		// the user row last — one transaction, all-or-nothing.
		db.delete(session).where(eq(session.userId, userId)),
		db.delete(account).where(eq(account.userId, userId)),
		db.delete(favorites).where(eq(favorites.userId, userId)),
		db.delete(progress).where(eq(progress.userId, userId)),
		db.delete(emailPreferences).where(eq(emailPreferences.userId, userId)),
		db.delete(listenUserDays).where(eq(listenUserDays.userId, userId)),
		...(email
			? [
					db
						.delete(verification)
						// The plugin stores the address AS TYPED (mixed case possible),
						// while the user row may hold another casing — compare lowered.
						.where(sql`lower(json_extract(${verification.value}, '$.email')) = lower(${email})`),
				]
			: []),
		db.delete(user).where(eq(user.id, userId)),
		// Identity out of the raw events; the anonymous aggregates stay.
		db.update(listenEvents).set({ userId: null }).where(eq(listenEvents.userId, userId)),
		// Ended (non-blocking — the guard refused otherwise) subscription rows
		// keep the billing history but lose the link to the person.
		db.update(subscriptions).set({ userId: null }).where(eq(subscriptions.userId, userId)),
	]);
}

/**
 * POST /api/account/delete — the guarded wipe.
 */
export async function handleDeleteAccount(deps: DeleteAccountDeps): Promise<Response> {
	const userId = await deps.getSession();
	if (userId === null) {
		return jsonError("sign in required", 401);
	}

	// Recent sign-in gate, before any other work. 403 `reauth_required` is
	// machine-readable: the UI offers a fresh magic link instead of an error.
	const createdAt = await deps.getSessionCreatedAt();
	const now = deps.now ?? Date.now();
	if (createdAt === null || now - createdAt > RECENT_SIGN_IN_MS) {
		return jsonError("reauth_required", 403);
	}

	const blocking = await deps.db
		.select({ id: subscriptions.id })
		.from(subscriptions)
		.where(
			and(eq(subscriptions.userId, userId), inArray(subscriptions.status, [...BLOCKING_STATUSES])),
		)
		.limit(1);

	if (blocking.length > 0) {
		// The baseline's cancel-first scenario. Machine-readable `error`, so
		// the UI can branch without parsing prose.
		return jsonError("cancel-first", 409);
	}

	await deleteAccountData(deps.db, userId);
	return new Response(null, { status: 204 });
}
