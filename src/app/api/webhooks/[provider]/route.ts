/**
 * POST /api/webhooks/[provider] — payment provider webhook endpoint (task 8.5).
 *
 * Responses (design decision 10): 404 for an unknown provider, 401 for a
 * failed signature, 200 otherwise (accepted, duplicate, skipped — or rejected
 * for a signed payload that fails schema validation). Providers treat non-2xx
 * as failed deliveries and retry, and a duplicate or an out-of-order event is
 * not a failure, it is an acknowledgement.
 *
 * Why the raw body: signature verification runs over the body exactly as it
 * was delivered. Reading the body with request.text() preserves those bytes;
 * parsing and re-serializing JSON would reorder keys and change whitespace,
 * and the HMAC over the re-serialization would never match. parseEvent is
 * given the same raw string, not a re-encoded payload.
 *
 * Why per-request provider construction: the provider id comes from the URL
 * segment and the webhook secret from the request's env binding, which exists
 * only inside a request context (design decision 9 — there is no global
 * client). Construction is stateless and cheap, so the registry is consulted
 * once per request instead of caching instances at module scope.
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { ZodError } from "zod";
import { getDb } from "@/db/client";
import { processBillingEvent } from "@/lib/billing/process";
import { createBillingProvider } from "@/lib/billing/registry";
import type { BillingEvent } from "@/lib/billing/types";
import { readBodyCapped } from "@/lib/http/read-body";

// Side-effect import: Paddle's factory only exists in the registry once this
// module has been loaded (see the registry's module comment). Without it,
// createBillingProvider("paddle") would return undefined and every delivery
// would be answered with 404.
import "@/lib/billing/paddle";

/** Paddle events are a few KB; 256 KB is generous headroom. */
const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

export async function POST(
	request: Request,
	ctx: { params: Promise<{ provider: string }> },
): Promise<Response> {
	// Raw body first: it is needed for both verification and parsing, and it
	// must be the untouched bytes (see the file comment above).
	// Bounded before anything else: the signature is verified over the whole
	// body, so an unbounded read would let an unauthenticated caller make the
	// Worker buffer arbitrary bytes.
	const rawBody = await readBodyCapped(request, MAX_WEBHOOK_BODY_BYTES);
	if (rawBody === null) {
		return Response.json({ error: "body too large" }, { status: 413 });
	}

	// Next.js 16 route handlers receive dynamic params as a Promise.
	const { provider } = await ctx.params;

	// Sync request context is valid in route handlers (see src/db/client.ts).
	const { env } = getCloudflareContext();
	// PADDLE_WEBHOOK_SECRET is provisioned as a Wrangler secret (task 8.6), so
	// it lives in .dev.vars / `wrangler secret put`, not in wrangler.jsonc; the
	// generated Cloudflare.Env only carries it once the secret exists locally.
	// The narrow intersection keeps this route compiling before and after
	// `pnpm cf-typegen` has seen it.
	const secret = (env as Cloudflare.Env & { PADDLE_WEBHOOK_SECRET?: string }).PADDLE_WEBHOOK_SECRET;

	const billingProvider = createBillingProvider(provider, { secret });
	if (!billingProvider) {
		return Response.json({ error: "unknown provider" }, { status: 404 });
	}

	if (!(await billingProvider.verifyWebhook(rawBody, request.headers))) {
		return Response.json({ error: "invalid signature" }, { status: 401 });
	}

	// A signed-but-schema-invalid payload must not become a 500: 2xx is the
	// only response that stops the provider from retrying, and endless retries
	// of a payload we will never accept can eventually get the destination
	// auto-disabled — killing the whole billing pipeline. An unmapped-but-signed
	// event is answered 200 { result: "rejected" } instead; observability is
	// the worker log plus the response body (never the raw body, which may
	// contain PII). add-subscription-checkout may add a dead-letter record for
	// these. Anything else still fails loudly as a 500.
	let event: BillingEvent;
	try {
		event = billingProvider.parseEvent(rawBody);
	} catch (err) {
		if (!(err instanceof ZodError)) {
			throw err;
		}
		console.error("[webhook] schema-rejected payload", provider, err.message);
		return Response.json({ ok: true, result: "rejected" }, { status: 200 });
	}

	const result = await processBillingEvent(await getDb(), event, { provider });
	return Response.json({ ok: true, result });
}
