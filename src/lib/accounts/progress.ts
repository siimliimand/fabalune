/**
 * /api/progress — server-side playback progress (add-free-accounts task
 * 2.2, design decision 4). Rows key the chapter LANGUAGE VERSION
 * (`progress(user_id, chapter_i18n_id)`) — the id pages already pass the
 * player (the `chapterI18nId` prop) and analytics stores in events.
 *
 * - POST { chapterI18nId, positionSec } → 204: an UPSERT whose timestamp is
 *   the SERVER's receive time — client clocks never decide which device's
 *   position is newer. Newest-write-wins at the row level; the sync module
 *   (src/lib/player/progress-sync.ts) picks the winner across devices at
 *   load.
 * - GET ?chapter=<chapterI18nId> → 200 { positionS, updatedAt } or 404 when
 *   no row exists yet (the client treats both as "no server position").
 * - Anonymous → 401 for both.
 *
 * The handler modules live here (the handleStream/handleListen seam);
 * relative imports only — workers-runtime tests exercise them directly.
 */

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../../db/client";
import { progress } from "../../db/schema";

export const progressSaveSchema = z.object({
	chapterI18nId: z.string().min(1).max(64),
	// One episode never runs a day; the bound caps a hostile body's range.
	positionSec: z.number().int().min(0).max(86_400),
});

export type ProgressDeps = {
	db: Db;
	getSession: () => Promise<string | null>;
};

function jsonError(message: string, status: number): Response {
	return new Response(JSON.stringify({ error: message }), {
		status,
		headers: { "content-type": "application/json" },
	});
}

/**
 * POST /api/progress — upsert one position with server receive time.
 */
export async function handleProgressSave(request: Request, deps: ProgressDeps): Promise<Response> {
	const userId = await deps.getSession();
	if (userId === null) {
		return jsonError("sign in required", 401);
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return jsonError("unreadable body", 400);
	}
	const parsed = progressSaveSchema.safeParse(body);
	if (!parsed.success) {
		return jsonError("invalid position", 400);
	}

	const { chapterI18nId, positionSec } = parsed.data;
	await deps.db
		.insert(progress)
		.values({ userId, chapterI18nId, positionS: positionSec, updatedAt: Date.now() })
		.onConflictDoUpdate({
			target: [progress.userId, progress.chapterI18nId],
			set: { positionS: positionSec, updatedAt: Date.now() },
		});
	return new Response(null, { status: 204 });
}

/**
 * GET /api/progress?chapter=<id> — the stored position for one chapter
 * language version, or 404 when none. `cache-control: no-store`: the
 * response is per-user and must never sit in any cache.
 */
export async function handleProgressLoad(url: URL, deps: ProgressDeps): Promise<Response> {
	const userId = await deps.getSession();
	if (userId === null) {
		return jsonError("sign in required", 401);
	}
	const chapterI18nId = url.searchParams.get("chapter") ?? "";
	if (chapterI18nId.length === 0 || chapterI18nId.length > 64) {
		return jsonError("invalid chapter", 400);
	}
	const [row] = await deps.db
		.select({ positionS: progress.positionS, updatedAt: progress.updatedAt })
		.from(progress)
		.where(and(eq(progress.userId, userId), eq(progress.chapterI18nId, chapterI18nId)))
		.limit(1);
	if (!row) {
		return jsonError("no position", 404);
	}
	return new Response(JSON.stringify(row), {
		status: 200,
		headers: { "content-type": "application/json", "cache-control": "no-store" },
	});
}
