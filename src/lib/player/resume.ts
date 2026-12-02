/**
 * The device-local resume store (add-audio-player task 1.2, design decision
 * 4) — pure logic over a `Storage`-shaped interface, no browser globals, so
 * the unit tests run against a fake storage.
 *
 * `fab:pos:<chapterId>` in localStorage holds `{ positionSec, updatedAt }`.
 * The privacy spec explicitly permits this device-local listening position;
 * it never reaches the server. Signed-in cross-device resume stays with
 * `add-free-accounts` (C11), which adds server sync behind the same module
 * boundary.
 *
 * Eligibility: a stored position resumes only when it is meaningfully into
 * the episode (≥ ~5 s — otherwise start from the top) and safely away from
 * the end (≥ ~15 s before it — a position at the tail means the listener
 * finished, or nearly did). Completion clears the entry.
 *
 * Storage failures never throw (blocked site data, quota exceeded): the
 * player calls these from play/pause/timeupdate/ended handlers, and a throw
 * there would skip playback, autoplay and progress sync.
 */

/** The storage interface the player hands in (injected, never imported). */
export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * A storage accessor that never throws: reading `window.localStorage` itself
 * throws a SecurityError when site data is blocked, so the access goes
 * through a getter evaluated inside a try. Null when storage is unavailable
 * — every function below accepts null and degrades to "nothing stored".
 */
export function safeStorage(get: () => KeyValueStorage | null | undefined): KeyValueStorage | null {
	try {
		return get() ?? null;
	} catch {
		return null;
	}
}

export const RESUME_KEY_PREFIX = "fab:pos:";

/** Positions closer than this to the episode start do not resume. */
export const MIN_RESUME_POSITION_S = 5;

/** Positions closer than this to the episode end do not resume. */
export const END_GUARD_S = 15;

/** Minimum gap between throttled background saves. */
export const SAVE_THROTTLE_MS = 5000;

export type StoredPosition = { positionSec: number; updatedAt: number };

/** The localStorage key of one chapter's position. */
export function resumeKey(chapterId: string): string {
	return `${RESUME_KEY_PREFIX}${chapterId}`;
}

/**
 * The stored position of a chapter, or null when none is stored or the
 * record is corrupt (hand-edited localStorage must never throw in the
 * player).
 */
export function loadPosition(
	storage: KeyValueStorage | null,
	chapterId: string,
): StoredPosition | null {
	if (storage === null) {
		return null;
	}
	try {
		const raw = storage.getItem(resumeKey(chapterId));
		if (raw === null) {
			return null;
		}
		const parsed = JSON.parse(raw) as Partial<StoredPosition>;
		if (
			typeof parsed.positionSec === "number" &&
			Number.isFinite(parsed.positionSec) &&
			parsed.positionSec >= 0 &&
			typeof parsed.updatedAt === "number" &&
			Number.isFinite(parsed.updatedAt)
		) {
			return { positionSec: parsed.positionSec, updatedAt: parsed.updatedAt };
		}
	} catch {
		// fall through: corrupt JSON (or a throwing storage) is treated like a
		// missing record
	}
	return null;
}

/**
 * Save a position. Background saves (timeupdate) are throttled to one per
 * {@link SAVE_THROTTLE_MS} per chapter; `force` skips the throttle for the
 * event-driven saves (pause, pagehide) that must land immediately.
 */
export function savePosition(
	storage: KeyValueStorage | null,
	chapterId: string,
	positionSec: number,
	nowMs: number,
	opts: { force?: boolean } = {},
): void {
	if (storage === null) {
		return;
	}
	if (!opts.force) {
		const stored = loadPosition(storage, chapterId);
		if (stored !== null && nowMs - stored.updatedAt < SAVE_THROTTLE_MS) {
			return;
		}
	}
	try {
		storage.setItem(resumeKey(chapterId), JSON.stringify({ positionSec, updatedAt: nowMs }));
	} catch {
		// quota exceeded / storage blocked: the position is simply not kept
	}
}

/** Forget a chapter's position (natural completion clears it). */
export function clearPosition(storage: KeyValueStorage | null, chapterId: string): void {
	if (storage === null) {
		return;
	}
	try {
		storage.removeItem(resumeKey(chapterId));
	} catch {
		// storage blocked: nothing to forget
	}
}

/**
 * Whether a stored position may resume: at least
 * {@link MIN_RESUME_POSITION_S} in and at least {@link END_GUARD_S} before
 * the end. `durationSec` comes from the loaded media metadata; callers only
 * consult this once the duration is known.
 */
export function shouldResume(positionSec: number, durationSec: number): boolean {
	return positionSec >= MIN_RESUME_POSITION_S && durationSec - positionSec >= END_GUARD_S;
}

/**
 * The position after skipping `deltaS` seconds: never before the start and,
 * when the length is known, never past the end (fix-site-review-findings 4.4).
 */
export function skipPosition(currentS: number, deltaS: number, durationS: number): number {
	const limit = Number.isFinite(durationS) && durationS > 0 ? durationS : Number.POSITIVE_INFINITY;
	return Math.min(Math.max(0, currentS + deltaS), limit);
}
