/**
 * POST /api/listen — the insert-only ingest of first-party listen events
 * (add-listen-tracking task 2.1, design decision 1). All logic lives here;
 * the route file only wires the real dependencies in (the same seam as
 * `handleStream`).
 *
 * The endpoint stays cheap enough to be fire-and-forget, but it is an
 * unauthenticated write, so it is bounded on every axis
 * (harden-review-findings task 2.2):
 *   - same-origin only (the route applies src/lib/auth/same-origin.ts —
 *     `navigator.sendBeacon` sends `Sec-Fetch-Site: same-origin`);
 *   - per-IP rate limit through the LISTEN_LIMITER binding (fail-open when
 *     the binding is absent or in development, the AUTH_LIMITER posture);
 *   - body capped at MAX_BODY_BYTES, enforced on the declared
 *     Content-Length AND while reading (a chunked body cannot slip past);
 *   - zod shape-validation (batch ≤ 20 events, bounded field lengths);
 *   - per-event seconds clamped to MAX_EVENT_SECONDS;
 *   - ONE read: events whose `chapter_i18n_id` is not an existing, publicly
 *     playable (published or beta) chapter version are dropped before the
 *     insert, so spoofed ids cost nothing.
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

import { inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../../db/client";
import { chapterI18n, listenEvents } from "../../db/schema";
import { LISTEN_EVENT_TYPES } from "../../db/schema/vocabulary";
import type { RateLimiterBinding } from "../auth/route-guard";
import { jsonError } from "../http/json-error";
import { newUlid } from "../ulid";

/**
 * Largest accepted request body. A full batch of 20 events with maximal
 * field lengths serializes to well under 4 KB; 16 KB leaves room for
 * whitespace while bounding what an abuser can make the Worker buffer.
 */
export const MAX_BODY_BYTES = 16 * 1024;

/**
 * Largest per-event `seconds` value stored. The player sends the listening
 * seconds accumulated since the previous event (src/lib/player/analytics.ts:
 * timeupdate deltas ≤ 2 s each, only while playing, flushed at milestones,
 * on completion and when the page hides), so a legitimate value is bounded
 * by one stretch of real listening between two events — a quarter of an
 * episode in the common case, a whole episode at most when the listener
 * replays. Four hours is far above any episode; larger values are clamped,
 * not refused (the event itself is still real).
 */
export const MAX_EVENT_SECONDS = 4 * 60 * 60;

/** chapter_i18n statuses a visitor can play: published, and beta (public, noindex). */
const PLAYABLE_STATUSES = ["published", "beta"] as const;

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
	/** The LISTEN_LIMITER binding when configured; null/absent skips the limiter. */
	limiter?: RateLimiterBinding | null;
};

/**
 * Read the body as text, refusing more than `maxBytes` — on the declared
 * Content-Length first, then while streaming (the header may be absent or
 * wrong). Null means "too large".
 */
async function readBodyCapped(request: Request, maxBytes: number): Promise<string | null> {
	const declared = Number(request.headers.get("content-length"));
	if (Number.isFinite(declared) && declared > maxBytes) {
		return null;
	}
	if (request.body === null) {
		return "";
	}
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) {
			break;
		}
		total += value.byteLength;
		if (total > maxBytes) {
			await reader.cancel().catch(() => {});
			return null;
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder().decode(bytes);
}

/** The ids among `ids` that name a playable chapter language version. */
async function playableChapterIds(db: Db, ids: string[]): Promise<Set<string>> {
	const rows = await db
		.select({ id: chapterI18n.id, status: chapterI18n.status })
		.from(chapterI18n)
		.where(inArray(chapterI18n.id, ids));
	return new Set(
		rows
			.filter((row) => (PLAYABLE_STATUSES as readonly string[]).includes(row.status))
			.map((row) => row.id),
	);
}

/**
 * Handle one beacon: validate, attach identity, insert, answer 204. A 400
 * never carries details worth spoofing against — the player doesn't read
 * responses, so the body is only a debugging hint.
 */
export async function handleListen(request: Request, deps: ListenDeps): Promise<Response> {
	if (deps.limiter) {
		const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
		const { success } = await deps.limiter.limit({ key: ip });
		if (!success) {
			return jsonError("too many requests", 429, { "retry-after": "60" });
		}
	}

	const text = await readBodyCapped(request, MAX_BODY_BYTES);
	if (text === null) {
		return jsonError("body too large", 413);
	}
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return jsonError("unreadable body", 400);
	}
	const parsed = listenBatchSchema.safeParse(body);
	if (!parsed.success) {
		return jsonError("invalid events", 400);
	}

	// One read (≤ 20 distinct ids — the batch cap): spoofed or unpublished
	// chapter ids are dropped, never stored.
	const ids = [...new Set(parsed.data.events.map((event) => event.chapterI18nId))];
	const playable = await playableChapterIds(deps.db, ids);
	const events = parsed.data.events.filter((event) => playable.has(event.chapterI18nId));
	if (events.length === 0) {
		return new Response(null, { status: 204 });
	}

	const userId = await deps.getSession();
	const at = Date.now();
	const rows = events.map((event) => ({
		id: newUlid(at),
		sessionId: event.sessionId,
		userId,
		chapterI18nId: event.chapterI18nId,
		type: event.type,
		seconds: Math.min(event.seconds, MAX_EVENT_SECONDS),
		at,
	}));
	await deps.db.insert(listenEvents).values(rows);
	return new Response(null, { status: 204 });
}
