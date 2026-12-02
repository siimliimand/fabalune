// Cache purge on publish (content-pipeline "Publication effects"): the
// pipeline calls the Worker's POST /api/admin/revalidate — the endpoint the
// platform built in Stage 0 (bearer REVALIDATE_TOKEN, { tags, paths }).
// Tags follow the contract pinned in src/lib/cache-tags.ts: the pipeline
// builds them with storyTags/catalogTags/collectionTags so a rename fails
// loudly in one place instead of silently breaking purges.

import { z } from "zod";

const revalidateResponseSchema = z.object({
	revalidated: z.boolean(),
	tags: z.array(z.string()).default([]),
	paths: z.array(z.string()).default([]),
});

export class RevalidateError extends Error {
	constructor(
		message: string,
		readonly status?: number,
	) {
		super(message);
		this.name = "RevalidateError";
	}
}

export type RevalidateConfig = {
	siteOrigin: string;
	revalidateToken: string;
};

/**
 * Purge cache tags and/or page paths. At least one of each list is non-empty
 * in practice; an empty call is refused locally (it would be a silent no-op
 * that looks like success in a publish log). `expire: true` (unpublish /
 * takedown) makes the Worker expire the tags immediately rather than serve
 * stale content while revalidating.
 */
export async function revalidate(
	config: RevalidateConfig,
	payload: { tags: readonly string[]; paths: readonly string[]; expire?: boolean },
): Promise<{ tags: string[]; paths: string[] }> {
	if (payload.tags.length === 0 && payload.paths.length === 0) {
		throw new RevalidateError("revalidate called with no tags and no paths");
	}
	const response = await fetch(`${config.siteOrigin}/api/admin/revalidate`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${config.revalidateToken}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({
			tags: payload.tags,
			paths: payload.paths,
			// Only sent when set, so ordinary publishes keep the same body.
			...(payload.expire ? { expire: true } : {}),
		}),
	});
	const body: unknown = await response.json().catch(() => null);
	if (response.status === 401) {
		throw new RevalidateError(
			`revalidate refused (401): the configured REVALIDATE_TOKEN does not match ${config.siteOrigin}`,
			401,
		);
	}
	const parsed = revalidateResponseSchema.safeParse(body);
	if (!response.ok || !parsed.success) {
		throw new RevalidateError(
			`revalidate failed (HTTP ${response.status}): ${JSON.stringify(body)}`,
			response.status,
		);
	}
	return parsed.data;
}
