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

	const deps: DeleteAccountDeps = {
		db: getDb(),
		getSession: async () => {
			// better-auth is constructed per request from the request's
			// environment (design decision 9); null means anonymous.
			const auth = getAuth(env);
			const session = await auth.api.getSession({ headers: request.headers });
			return session?.user?.id ?? null;
		},
	};

	return handleDeleteAccount(deps);
}
