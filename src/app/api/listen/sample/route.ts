/**
 * POST /api/listen/sample — the voice-sample play counter
 * (add-voice-sample task 3.1, design decision 4). A separate path from
 * /api/listen so sample plays can never reach the gate tables. No session
 * lookup: the counter carries no identity. All logic lives in
 * `handleSampleListen` (src/lib/analytics/sample-ingest.ts); this file only
 * wires the real dependencies in.
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/db/client";
import { handleSampleListen, type SampleListenDeps } from "@/lib/analytics/sample-ingest";
import { configuredAuthUrl, refuseCrossOrigin } from "@/lib/auth/same-origin";

export async function POST(request: Request): Promise<Response> {
	// Sync request context is valid in route handlers (see src/db/client.ts).
	const { env } = getCloudflareContext();

	const refused = refuseCrossOrigin(request, [configuredAuthUrl(env)]);
	if (refused) {
		return refused;
	}

	const deps: SampleListenDeps = {
		db: getDb(),
		// The listen beacon's limiter and posture: absent binding or
		// development → skipped (fail-open off-production).
		limiter: env.NEXTJS_ENV === "development" ? null : (env.LISTEN_LIMITER ?? null),
	};

	return handleSampleListen(request, deps);
}
