import { z } from "zod";

/**
 * Runtime-safe helpers for the on-demand revalidation endpoint
 * (`POST /api/admin/revalidate`). Kept free of Next.js imports so the route
 * file stays a thin adapter and these functions can be unit-tested in plain
 * Node. Everything here runs on the Workers runtime: Web Crypto only, no
 * node:crypto.
 */

const bearerTokenPattern = /^\s*bearer\s+(.+?)\s*$/i;

/**
 * Extract the token from an `Authorization` header value.
 *
 * Accepts `Bearer <token>` (scheme case-insensitive, per RFC 9110) and returns
 * "" for anything else — missing header, wrong scheme, or malformed value.
 */
export function extractBearerToken(authorization: string | null): string {
	if (authorization === null) {
		return "";
	}
	const match = bearerTokenPattern.exec(authorization);
	return match?.[1] ?? "";
}

/**
 * Constant-time comparison of the provided token against the expected secret.
 *
 * Both strings are hashed with SHA-256 (Web Crypto `crypto.subtle.digest`,
 * available on the Workers runtime and in Node ≥ 15), and the two 32-byte
 * digests are compared byte-by-byte with a running difference. The loop reads
 * every byte of both digests and never exits early, so its cost is
 * data-independent.
 *
 * Why digests instead of comparing the raw strings: digests are always exactly
 * 32 bytes, so the comparison has a fixed length no matter how long either
 * token is — a raw comparison would leak the secret's length through
 * early-exit timing. Collisions are not a practical concern because SHA-256
 * is preimage-resistant; an attacker cannot craft a short token whose digest
 * matches.
 *
 * When no token is configured (`expected` is undefined or empty) the result is
 * always false — but the provided token is still digested and compared against
 * a digest of the empty string, so the call's timing stays uniform either way.
 */
export async function tokensMatch(
	provided: string,
	expected: string | undefined,
): Promise<boolean> {
	const configured = expected !== undefined && expected.length > 0;
	const encoder = new TextEncoder();
	const [providedDigest, expectedDigest] = await Promise.all([
		crypto.subtle.digest("SHA-256", encoder.encode(provided)),
		crypto.subtle.digest("SHA-256", encoder.encode(configured ? expected : "")),
	]);
	const providedBytes = new Uint8Array(providedDigest);
	const expectedBytes = new Uint8Array(expectedDigest);
	// Drip-feed both sides: fold every byte pair into a running difference,
	// with no early exit on the first mismatch.
	let difference = 0;
	for (let i = 0; i < providedBytes.length; i++) {
		difference |= providedBytes[i] ^ expectedBytes[i];
	}
	return difference === 0 && configured;
}

/**
 * Body of `POST /api/admin/revalidate`: cache tags and/or page paths to
 * invalidate. Both arrays are optional (defaulting to empty) but at least one
 * must be non-empty. Keys are strict — unknown keys are rejected.
 */
export const revalidateBodySchema = z
	.strictObject({
		// Max 256 chars: revalidateTag ignores longer tags (see its docs).
		tags: z.array(z.string().min(1).max(256)).max(100).default([]),
		paths: z.array(z.string().min(1).max(2048)).max(100).default([]),
		// true: expire the tags immediately (no stale-while-revalidate), for
		// unpublish/takedown, where the next request must not see the cached page.
		expire: z.boolean().optional(),
	})
	.check((payload) => {
		if (payload.value.tags.length === 0 && payload.value.paths.length === 0) {
			payload.issues.push({
				code: "custom",
				input: payload.value,
				message: 'at least one of "tags" or "paths" must be non-empty',
			});
		}
	});

export type RevalidateBody = z.infer<typeof revalidateBodySchema>;

/**
 * Validate an already-parsed JSON body. Returns the parsed body (with both
 * arrays defaulted) or throws `z.ZodError`, which the route handler catches
 * and turns into a 400 response.
 */
export function parseRevalidateBody(input: unknown): RevalidateBody {
	return revalidateBodySchema.parse(input);
}
