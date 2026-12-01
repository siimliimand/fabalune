/**
 * POST /api/email-preferences — the weekly-digest opt-in endpoint
 * (add-weekly-email task 2.1). Logic lives in handleEmailPreferencesSave
 * (src/lib/accounts/email-preferences.ts); this file only wires the real
 * dependencies in — the favorites route seam: per-request db, better-auth
 * session read server-side.
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/db/client";
import {
	type EmailPreferencesDeps,
	handleEmailPreferencesSave,
} from "@/lib/accounts/email-preferences";
import { configuredAuthUrl, refuseCrossOrigin } from "@/lib/auth/same-origin";
import { getAuth } from "@/lib/auth/server";

export async function POST(request: Request): Promise<Response> {
	const { env } = getCloudflareContext();
	// Same-origin gate first (harden-review-findings 2.1).
	const refused = refuseCrossOrigin(request, [configuredAuthUrl(env)]);
	if (refused) {
		return refused;
	}
	const deps: EmailPreferencesDeps = {
		db: getDb(),
		getSession: async () => {
			// better-auth is constructed per request from the request's
			// environment (design decision 9); null means anonymous.
			const auth = getAuth(env);
			const session = await auth.api.getSession({ headers: request.headers });
			return session?.user?.id ?? null;
		},
	};
	return handleEmailPreferencesSave(request, deps);
}
