/**
 * Server-side progress sync (add-free-accounts task 1.3, design decision 4)
 * — pure logic over an injectable fetch, so the winner selection is
 * unit-testable without a browser and the player wiring stays thin.
 *
 * The server stores one position per chapter LANGUAGE VERSION
 * (`progress` table, keyed `chapter_i18n.id`); the device-local store keeps
 * its C07 shape and key (`fab:pos:<chapterId>` in localStorage). The player
 * loads both and applies the WINNER — newer `updatedAt` wins; when the
 * server has nothing (anonymous visitor, or an account's first device) the
 * device-local position survives, so a position earned anonymously is not
 * lost by signing in.
 *
 * Clocks: `updatedAt` on both sides is wall-clock milliseconds. The server
 * row's stamp is the server's receive time; the local one is the device's
 * clock at save time. Two devices' clocks can drift, but the eligibility
 * guards and the bedtime use case make a seconds-scale mistake invisible
 * (design decision 4's stated trade-off).
 *
 * Eligibility is NOT applied here: a stored tail position must never
 * resume, but only the loaded media knows its duration — the player applies
 * the existing `shouldResume` (resume.ts) at loadedmetadata, exactly as it
 * does for the device-local position today.
 */

import { type StoredPosition, shouldResume } from "./resume";

/** The server row's wire shape (GET /api/progress JSON body). */
export type ServerProgress = { positionS: number; updatedAt: number };

/** Bounds of a sane position row — a corrupt payload must never throw. */
const MAX_POSITION_S = 86_400;
const MAX_UPDATED_AT_MS = 4_102_444_800_000; // 2100-01-01, generous ceiling

/**
 * Parse a GET /api/progress response body: `{ positionS, updatedAt }` with
 * finite, in-bounds numbers — or null (anonymous 401, no row, corrupt
 * payload: all render as "no server position").
 */
export function parseServerProgress(payload: unknown): ServerProgress | null {
	if (typeof payload !== "object" || payload === null) {
		return null;
	}
	const { positionS, updatedAt } = payload as Record<string, unknown>;
	if (
		typeof positionS !== "number" ||
		!Number.isFinite(positionS) ||
		positionS < 0 ||
		positionS > MAX_POSITION_S ||
		typeof updatedAt !== "number" ||
		!Number.isFinite(updatedAt) ||
		updatedAt < 0 ||
		updatedAt > MAX_UPDATED_AT_MS
	) {
		return null;
	}
	return { positionS, updatedAt };
}

/**
 * The winner: the newer of the device-local and server positions; the other
 * side absent or unparsable → the one that exists; neither → null. A tie
 * (same millisecond) keeps the LOCAL value — it is the position this device
 * already showed, so preferring it avoids a needless jump.
 */
export function pickResumePosition(
	local: StoredPosition | null,
	server: ServerProgress | null,
): StoredPosition | null {
	if (server === null) {
		return local;
	}
	if (local === null) {
		return { positionSec: server.positionS, updatedAt: server.updatedAt };
	}
	return server.updatedAt > local.updatedAt
		? { positionSec: server.positionS, updatedAt: server.updatedAt }
		: local;
}

/**
 * Whether a winner may actually resume (the resume.ts eligibility, applied
 * at apply time when the duration is known): meaningfully into the episode
 * and safely away from its end — a stored tail position never jumps back.
 */
export function serverPositionResumes(position: ServerProgress, durationSec: number): boolean {
	return shouldResume(position.positionS, durationSec);
}

export type ProgressApiDeps = {
	/** Injectable for tests; defaults to global fetch. */
	fetchImpl?: typeof fetch;
};

export type LoadedProgress = {
	/** The server position, or null (no row, corrupt body, network failure). */
	server: ServerProgress | null;
	/**
	 * Whether a session exists: true on 200/404 (signed in; saves may POST),
	 * false on 401 and any other failure (anonymous → exactly today's
	 * device-local behaviour, and no wasted save POSTs).
	 */
	signedIn: boolean;
};

/**
 * GET /api/progress?chapter=<chapterI18nId> — the server position plus the
 * sign-in signal the player needs. Never throws: any failure renders as
 * `{ server: null, signedIn: false }` (the device-local fallback).
 */
export async function loadServerProgress(
	chapterI18nId: string,
	deps: ProgressApiDeps = {},
): Promise<LoadedProgress> {
	const doFetch = deps.fetchImpl ?? fetch;
	try {
		const response = await doFetch(`/api/progress?chapter=${encodeURIComponent(chapterI18nId)}`);
		if (response.status === 401) {
			return { server: null, signedIn: false };
		}
		if (response.status === 404) {
			return { server: null, signedIn: true };
		}
		if (!response.ok) {
			return { server: null, signedIn: false };
		}
		// A 200 proves the session even when the body is unreadable — saves
		// stay enabled; the position just falls back to device-local.
		let payload: unknown = null;
		try {
			payload = await response.json();
		} catch {
			payload = null;
		}
		return { server: parseServerProgress(payload), signedIn: true };
	} catch {
		return { server: null, signedIn: false };
	}
}

/** Throttle for the background position saves (the resume store's cadence). */
export const PROGRESS_SAVE_THROTTLE_MS = 5000;

/**
 * POST /api/progress — a best-effort save; true when the server accepted
 * it. Failures return false (the caller keeps its last-sent timestamp so a
 * throttled retry is not lost entirely — the next natural save carries the
 * newer position). Anonymous visitors get 401 → false, once per episode
 * mount: the sign-in prompt is the page's business, not the player's.
 */
export async function saveServerProgress(
	chapterI18nId: string,
	positionS: number,
	deps: ProgressApiDeps = {},
): Promise<boolean> {
	const doFetch = deps.fetchImpl ?? fetch;
	try {
		const response = await doFetch("/api/progress", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ chapterI18nId, positionSec: Math.round(positionS) }),
		});
		return response.ok;
	} catch {
		return false;
	}
}

/**
 * The pagehide flush (design decision 4): `navigator.sendBeacon` with the
 * same body the fetch save posts — same-origin, so the session cookie rides
 * along; nothing to await during unload. Fire-and-forget like the listen
 * beacon; no-op where sendBeacon is missing.
 */
export function sendProgressBeacon(chapterI18nId: string, positionS: number): void {
	if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") {
		return;
	}
	const body = JSON.stringify({ chapterI18nId, positionSec: Math.round(positionS) });
	navigator.sendBeacon("/api/progress", new Blob([body], { type: "application/json" }));
}
