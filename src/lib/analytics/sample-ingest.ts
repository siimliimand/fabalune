/**
 * POST /api/listen/sample — the counter for voice-sample plays
 * (add-voice-sample task 3.1, design decision 4). All logic lives here; the
 * route file only wires the real dependencies in (the `handleListen` seam).
 *
 * Sample plays have their OWN path and their OWN table, so they can never
 * reach the gate numbers: this module writes only `voice_sample_days` (no
 * `listen_events` row, so nothing for the nightly rollup to fold into
 * `listen_rollups`), and nothing in `metrics.ts`'s gate queries reads that
 * table. The separation is structural, not a filter someone could forget.
 *
 * The guards mirror `handleListen` (src/lib/analytics/ingest.ts):
 *   - same-origin only (the route applies src/lib/auth/same-origin.ts);
 *   - per-IP rate limit through the LISTEN_LIMITER binding (fail-open when
 *     the binding is absent, the same posture as the listen beacon);
 *   - body capped at SAMPLE_MAX_BODY_BYTES, enforced on the declared
 *     Content-Length AND while reading;
 *   - zod shape-validation of one `{ sampleId, type }` object;
 *   - ONE read: ids that are not a `live` voice sample (draft, retired,
 *     unknown) are dropped before the write, so spoofed ids cost nothing.
 *
 * Identity: none. The counter needs no session id and no user id, and the
 * row carries no timestamp beyond the UTC day, so the anonymity rule holds
 * trivially — there is nothing to link across sessions.
 *
 * Relative imports only: workers-runtime tests exercise this module
 * directly (see src/db/queries/content.ts's note on the in-workerd
 * resolver).
 */

import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../../db/client";
import { voiceSampleDays, voiceSamples } from "../../db/schema";
import { SAMPLE_PLAY_TYPES } from "../../db/schema/vocabulary";
import type { RateLimiterBinding } from "../auth/route-guard";
import { jsonError } from "../http/json-error";
import { readBodyCapped } from "../http/read-body";
import { utcDay } from "./rollup";

/** One tiny JSON object: `{"sampleId":"…","type":"start"}` is well under 200 bytes. */
export const SAMPLE_MAX_BODY_BYTES = 512;

export const sampleEventSchema = z.object({
	sampleId: z.string().min(1).max(64),
	type: z.enum(SAMPLE_PLAY_TYPES),
});

export type SampleListenDeps = {
	db: Db;
	/** The LISTEN_LIMITER binding when configured; null/absent skips the limiter. */
	limiter?: RateLimiterBinding | null;
};

/**
 * Handle one sample beacon: validate, check the sample is live, increment
 * the day's counter, answer 204. A 400 never carries details worth
 * spoofing against — the client does not read responses.
 */
export async function handleSampleListen(
	request: Request,
	deps: SampleListenDeps,
): Promise<Response> {
	if (deps.limiter) {
		const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
		const { success } = await deps.limiter.limit({ key: ip });
		if (!success) {
			return jsonError("too many requests", 429, { "retry-after": "60" });
		}
	}

	const text = await readBodyCapped(request, SAMPLE_MAX_BODY_BYTES);
	if (text === null) {
		return jsonError("body too large", 413);
	}
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return jsonError("unreadable body", 400);
	}
	const parsed = sampleEventSchema.safeParse(body);
	if (!parsed.success) {
		return jsonError("invalid event", 400);
	}
	const { sampleId, type } = parsed.data;

	// One read: only a live sample counts; draft, retired and unknown ids
	// are dropped without a write.
	const [sample] = await deps.db
		.select({ lang: voiceSamples.lang, status: voiceSamples.status })
		.from(voiceSamples)
		.where(eq(voiceSamples.id, sampleId))
		.limit(1);
	if (sample?.status !== "live") {
		return new Response(null, { status: 204 });
	}

	await deps.db
		.insert(voiceSampleDays)
		.values({
			day: utcDay(Date.now()),
			sampleId,
			lang: sample.lang,
			starts: type === "start" ? 1 : 0,
			completions: type === "complete" ? 1 : 0,
		})
		.onConflictDoUpdate({
			target: [voiceSampleDays.day, voiceSampleDays.sampleId],
			set: {
				starts: sql`${voiceSampleDays.starts} + excluded.starts`,
				completions: sql`${voiceSampleDays.completions} + excluded.completions`,
			},
		});
	return new Response(null, { status: 204 });
}
