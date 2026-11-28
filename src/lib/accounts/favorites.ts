/**
 * /api/favorites — the story-favorites endpoints (add-free-accounts task
 * 2.1, design decision 3). Favorites are per STORY (`favorites(user_id,
 * story_id)`, the pair the primary key): toggling is idempotent, and the
 * account page resolves the best-available language version at render time.
 *
 * - POST { storyId, favorite: boolean } → 204 (session-gated; insert or
 *   delete, both no-ops when already in the state — a double-click or a
 *   replayed request cannot corrupt anything).
 * - GET → { storyIds: [...] } (the signed-in user's list; the heart
 *   components fetch it on mount).
 * - Anonymous → 401 for both; the UI renders a sign-in link instead.
 *
 * All logic lives here; the route file only wires real dependencies in (the
 * handleStream/handleListen seam). Relative imports only: workers-runtime
 * tests exercise this module directly (the in-workerd resolver ignores
 * tsconfig paths).
 */

import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../../db/client";
import { favorites } from "../../db/schema";

export const favoriteToggleSchema = z.object({
	storyId: z.string().min(1).max(64),
	favorite: z.boolean(),
});

export type FavoritesDeps = {
	db: Db;
	/** The better-auth session's user id, resolved server-side; null = anonymous. */
	getSession: () => Promise<string | null>;
};

function jsonError(message: string, status: number): Response {
	return new Response(JSON.stringify({ error: message }), {
		status,
		headers: { "content-type": "application/json" },
	});
}

const UNAUTHORIZED = () => jsonError("sign in required", 401);

/**
 * POST /api/favorites — set or clear one favorite. 204 either way: the
 * requested state is the truth, not a transition, so replays are harmless.
 */
export async function handleFavoriteToggle(
	request: Request,
	deps: FavoritesDeps,
): Promise<Response> {
	const userId = await deps.getSession();
	if (userId === null) {
		return UNAUTHORIZED();
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return jsonError("unreadable body", 400);
	}
	const parsed = favoriteToggleSchema.safeParse(body);
	if (!parsed.success) {
		return jsonError("invalid toggle", 400);
	}

	const { storyId, favorite } = parsed.data;
	if (favorite) {
		// The (user_id, story_id) pair is the PK: a re-favorite is a no-op.
		await deps.db
			.insert(favorites)
			.values({ userId, storyId, createdAt: Date.now() })
			.onConflictDoNothing();
	} else {
		await deps.db
			.delete(favorites)
			.where(and(eq(favorites.userId, userId), eq(favorites.storyId, storyId)));
	}
	return new Response(null, { status: 204 });
}

/**
 * GET /api/favorites — the user's favorited story ids (newest first; the
 * account page's list order). Shape `{ storyIds: string[] }`.
 */
export async function handleFavoritesList(deps: FavoritesDeps): Promise<Response> {
	const userId = await deps.getSession();
	if (userId === null) {
		return UNAUTHORIZED();
	}
	const rows = await deps.db
		.select({ storyId: favorites.storyId })
		.from(favorites)
		.where(eq(favorites.userId, userId))
		.orderBy(desc(favorites.createdAt));
	const body = JSON.stringify({
		storyIds: rows.map((row) => row.storyId),
	});
	return new Response(body, {
		status: 200,
		headers: { "content-type": "application/json", "cache-control": "no-store" },
	});
}
