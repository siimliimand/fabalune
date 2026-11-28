/**
 * POST /api/listen — the insert-only ingest of first-party listen events
 * (add-listen-tracking task 2.1, design decision 1). All logic lives here;
 * the route file only wires the real dependencies in (the same seam as
 * `handleStream`).
 *
 * The endpoint performs ZERO database reads: zod shape-validation only
 * (batch ≤ 20 events, bounded field lengths), one insert, 204. Integrity is
 * enforced later — the nightly rollup's joins drop rows whose
 * `chapter_i18n_id` resolves to nothing, so spoofed data costs insert space,
 * never wrong aggregates. The reporting path must stay cheap enough to be
 * fire-and-forget; per-beacon reads would make it neither.
 *
 * Identity (design decision 2): the session id rides from the client (a
 * per-page-load random UUID — never persisted client-side, so anonymous
 * events are unlinkable across sessions), but the user id is attached
 * SERVER-side from the better-auth session and never accepted from the
 * body, so events cannot be attributed to another account. `at` is the
 * server's receive time — the client never sets clocks.
 *
 * Relative imports only: workers-runtime tests exercise this module
 * directly (see src/db/queries/content.ts's note on the in-workerd
 * resolver).
 */

import { z } from "zod";
import type { Db } from "../../db/client";
import { listenEvents } from "../../db/schema";
import { LISTEN_EVENT_TYPES } from "../../db/schema/vocabulary";
import { newUlid } from "../ulid";

/** Field bounds: long enough for real ids and UUIDs, short enough to bound insert cost. */
export const listenEventSchema = z.object({
	sessionId: z.string().min(8).max(64),
	chapterI18nId: z.string().min(1).max(64),
	type: z.enum(LISTEN_EVENT_TYPES),
	// Delta seconds since the session's previous event; never a full day.
	seconds: z.number().int().min(0).max(86_400),
});

export const listenBatchSchema = z.object({
	events: z.array(listenEventSchema).min(1).max(20),
});

export type ListenEventInput = z.infer<typeof listenEventSchema>;

export type ListenDeps = {
	db: Db;
	/**
	 * The better-auth session's user id, or null for anonymous visitors —
	 * resolved server-side from the request headers (the stream route's
	 * pattern), never from the client body.
	 */
	getSession: () => Promise<string | null>;
};

/**
 * Handle one beacon: validate, attach identity, insert, answer 204. A 400
 * never carries details worth spoofing against — the player doesn't read
 * responses, so the body is only a debugging hint.
 */
export async function handleListen(request: Request, deps: ListenDeps): Promise<Response> {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return jsonError("unreadable body");
	}
	const parsed = listenBatchSchema.safeParse(body);
	if (!parsed.success) {
		return jsonError("invalid events");
	}

	const userId = await deps.getSession();
	const at = Date.now();
	const rows = parsed.data.events.map((event) => ({
		id: newUlid(at),
		sessionId: event.sessionId,
		userId,
		chapterI18nId: event.chapterI18nId,
		type: event.type,
		seconds: event.seconds,
		at,
	}));
	await deps.db.insert(listenEvents).values(rows);
	return new Response(null, { status: 204 });
}

function jsonError(message: string): Response {
	return new Response(JSON.stringify({ error: message }), {
		status: 400,
		headers: { "content-type": "application/json" },
	});
}
