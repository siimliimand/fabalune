/**
 * GET|HEAD /api/stream/[assetId] — audio streaming endpoint (task 9.4).
 *
 * All logic lives in `handleStream` (src/lib/stream.ts, design decision 11);
 * this file only wires the real dependencies into it: the database, the
 * better-auth session, both R2 buckets and the public-audio base URL. The
 * endpoint is same-origin on purpose — the <audio> element sends the session
 * cookie, so no token ever rides in a URL.
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { subscriptions } from "@/db/schema";
import { getAuth } from "@/lib/auth/server";
import { handleStream, type StreamDeps } from "@/lib/stream";

export async function GET(
	request: Request,
	ctx: { params: Promise<{ assetId: string }> },
): Promise<Response> {
	// Next.js 16 route handlers receive dynamic params as a Promise.
	const { assetId } = await ctx.params;

	// Sync request context is valid in route handlers (see src/db/client.ts).
	const { env } = getCloudflareContext();

	// PUBLIC_AUDIO_BASE_URL is the public bucket's public origin (e.g. a
	// custom domain on fabaluna-public). Like PADDLE_WEBHOOK_SECRET it is
	// provisioned outside wrangler.jsonc (.dev.vars / production secret), so
	// the generated Cloudflare.Env only carries it once `pnpm cf-typegen` has
	// seen it — the narrow intersection keeps this route compiling before and
	// after. Empty is survivable: free chapters then 302 to a relative/broken
	// URL instead of playing, which fails loudly and locally, never silently.
	const publicAudioBaseUrl = (env as Cloudflare.Env & { PUBLIC_AUDIO_BASE_URL?: string })
		.PUBLIC_AUDIO_BASE_URL;

	const deps: StreamDeps = {
		db: getDb(),
		getSession: async () => {
			// better-auth is constructed per request from the request's
			// environment (design decision 9). Its session shape is
			// `{ user: { id, ... } } | null`; anything less than a user id is
			// treated as signed out — the handler then answers 401.
			const auth = getAuth(env);
			const session = await auth.api.getSession({ headers: request.headers });
			const userId = session?.user?.id;
			return userId ? { userId } : null;
		},
		getSubscription: async (userId) => {
			// Entitlement pick rule: the user's newest subscription event wins,
			// across providers (`last_event_at` desc). A user should only ever
			// have one provider's rows, but the schema is provider-neutral, so
			// the most recently heard-from provider is the authoritative state;
			// ties fall to SQLite's row order, which no realistic tie crosses.
			const [row] = await getDb()
				.select({ status: subscriptions.status, currentPeriodEnd: subscriptions.currentPeriodEnd })
				.from(subscriptions)
				.where(eq(subscriptions.userId, userId))
				.orderBy(desc(subscriptions.lastEventAt))
				.limit(1);
			return row ?? null;
		},
		privateBucket: env.PRIVATE_BUCKET,
		publicBucket: env.PUBLIC_BUCKET,
		publicAudioBaseUrl: publicAudioBaseUrl ?? "",
	};

	return handleStream(request, assetId, deps);
}

// HEAD flows through the same handler: handleStream answers it with one R2
// head() call and identical status/headers but an empty body (src/lib/stream.ts).
export const HEAD = GET;
