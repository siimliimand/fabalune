/**
 * POST /api/account/delete — the guarded, transactional account wipe
 * (add-free-accounts task 2.3). Logic lives in `handleDeleteAccount`
 * (src/lib/accounts/delete-account.ts); this file only wires the real
 * dependencies in — the stream/listen route seam.
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/db/client";
import { type DeleteAccountDeps, handleDeleteAccount } from "@/lib/accounts/delete-account";
import { configuredAuthUrl, refuseCrossOrigin } from "@/lib/auth/same-origin";
import { getAuth } from "@/lib/auth/server";

export async function POST(request: Request): Promise<Response> {
	const { env } = getCloudflareContext();
	// Same-origin gate first (harden-review-findings 2.1): nothing below
	// runs for a cross-site POST.
	const refused = refuseCrossOrigin(request, [configuredAuthUrl(env)]);
	if (refused) {
		return refused;
	}

	// One better-auth session read serves both the user id and the session's
	// creation time (the recent-sign-in gate). better-auth is constructed per
	// request from the request's environment (design decision 9); null means
	// anonymous.
	let sessionRead: Promise<
		Awaited<ReturnType<ReturnType<typeof getAuth>["api"]["getSession"]>>
	> | null = null;
	const readSession = () => {
		sessionRead ??= getAuth(env).api.getSession({ headers: request.headers });
		return sessionRead;
	};

	const deps: DeleteAccountDeps = {
		db: getDb(),
		getSession: async () => (await readSession())?.user?.id ?? null,
		getSessionCreatedAt: async () => {
			const createdAt = (await readSession())?.session?.createdAt;
			return createdAt ? new Date(createdAt).getTime() : null;
		},
	};

	return handleDeleteAccount(deps);
}
