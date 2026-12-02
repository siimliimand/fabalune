/**
 * POST /api/admin/revalidate — on-demand revalidation endpoint.
 *
 * The publishing pipeline calls this Worker after content changes and sends
 * the cache tags and/or page paths to invalidate (design decision 5: the
 * endpoint accepts tags and paths). Auth is a bearer token taken from the
 * REVALIDATE_TOKEN binding and compared in constant time.
 *
 * Tags are revalidated with the recommended "max" profile, i.e. stale-while-
 * revalidate semantics: per the Next.js docs, "users receive stale content
 * while fresh data loads in the background". The single-argument revalidateTag
 * form is deprecated in Next 16, so the profile is always passed explicitly.
 * With `expire: true` in the body (unpublish/takedown) the profile is
 * `{ expire: 0 }`: stale content is never served, the next request is a
 * blocking cache miss. revalidatePath already invalidates immediately.
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { revalidatePath, revalidateTag } from "next/cache";
import { ZodError } from "zod";
import { jsonError } from "@/lib/http/json-error";
import { extractBearerToken, parseRevalidateBody, tokensMatch } from "@/lib/revalidate";

export async function POST(request: Request): Promise<Response> {
	// Sync request context is valid in route handlers (see src/db/client.ts).
	const { env } = getCloudflareContext();

	const token = extractBearerToken(request.headers.get("authorization"));
	if (!(await tokensMatch(token, env.REVALIDATE_TOKEN))) {
		return jsonError("unauthorized", 401);
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return jsonError("request body must be valid JSON", 400);
	}

	try {
		const { tags, paths, expire } = parseRevalidateBody(body);
		for (const tag of tags) {
			revalidateTag(tag, expire ? { expire: 0 } : "max");
		}
		for (const path of paths) {
			revalidatePath(path);
		}
		return Response.json({ revalidated: true, tags, paths });
	} catch (error) {
		if (error instanceof ZodError) {
			return Response.json(
				{ error: "invalid body", detail: error.issues[0]?.message },
				{ status: 400 },
			);
		}
		throw error;
	}
}
