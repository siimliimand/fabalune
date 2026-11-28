/**
 * The player's listen tracker (add-listen-tracking task 2.2, design decision
 * 6) — the client half of listening-analytics "First-party listen events".
 * Pure logic with an injectable beacon and clock: Player.tsx feeds it from
 * the existing media events and never lets a reporting failure touch
 * playback ("Non-blocking reporting").
 *
 * Behaviour pinned by the baseline:
 * - `started` on first play, once per page load;
 * - `pct25`/`pct50`/`pct75` fire when MAXIMUM progress crosses a threshold —
 *   seeking back never re-fires a milestone;
 * - seconds accumulate as timeupdate deltas only while playing (paused time
 *   never counts); a seek jump is not listening — deltas larger than one
 *   timeupdate interval are treated as seeks and contribute nothing;
 * - `completed` on ended, flushed immediately;
 * - the buffer flushes on a small size threshold, on
 *   visibilitychange→hidden and on pagehide (the autoplay handoff is a
 *   navigation, so the next episode starts from a fresh tracker);
 * - every send failure is swallowed — events stay buffered for the next
 *   flush and audio continues unaffected.
 *
 * Anonymity (design decision 2): the session id is `crypto.randomUUID()`,
 * generated per page load, held in memory only — no cookie, no storage, no
 * cross-session identifier (listening-analytics "No tracking of anonymous
 * listeners"). The signed-in user id is attached server-side by /api/listen.
 */

import type { ListenEventType } from "../../db/schema/vocabulary";
import { LISTEN_MILESTONES } from "../analytics/constants";

/** The beacon payload: exactly the batch /api/listen validates. */
export type TrackedEvent = {
	sessionId: string;
	chapterI18nId: string;
	type: ListenEventType;
	seconds: number;
};

export type ListenTrackerDeps = {
	/** One chapter language version row's id — the episode being measured. */
	chapterI18nId: string;
	/**
	 * The transport: returns true when the payload was queued. Production
	 * wraps `navigator.sendBeacon`; tests inject a spy.
	 */
	send: (body: string) => boolean;
	/** Injectable clock (tests pin time-dependent behaviour). */
	now?: () => number;
	/** Buffer size that triggers a flush (tests use a small value). */
	flushAt?: number;
};

/**
 * Largest timeupdate delta counted as listening, in seconds. timeupdate
 * fires roughly every 250 ms; anything much larger is a seek (or a stall
 * recovery), not accumulated play.
 */
export const MAX_COUNTED_DELTA_SEC = 2;

/** Endpoint the beacon posts to (route: src/app/api/listen/route.ts). */
export const LISTEN_ENDPOINT = "/api/listen";

export function createListenTracker(deps: ListenTrackerDeps) {
	const { chapterI18nId, send } = deps;
	const now = deps.now ?? (() => Date.now());
	const flushAt = deps.flushAt ?? 5;

	// Per page load, in memory only (design decision 2). crypto is available
	// in every secure context; a non-secure context (plain http LAN testing)
	// falls back to Math.random so tracking never breaks playback.
	let sessionId: string;
	try {
		sessionId = crypto.randomUUID();
	} catch {
		sessionId = `fallback-${Math.random().toString(36).slice(2)}`;
	}

	let buffer: TrackedEvent[] = [];
	let started = false;
	let completed = false;
	let playing = false;
	// Maximum observed progress fraction — milestones key off the maximum,
	// so seek-backs never re-fire.
	let maxRatio = 0;
	const fired = new Set<ListenEventType>();
	// Listening seconds since the previous emitted event; each event carries
	// the delta since its predecessor (design decision 3's `seconds` column).
	let pendingSeconds = 0;
	// Previous timeupdate position; 0 until the first update.
	let lastPositionSec = 0;

	function push(type: ListenEventType): void {
		buffer.push({ sessionId, chapterI18nId, type, seconds: Math.round(pendingSeconds) });
		pendingSeconds = 0;
		if (buffer.length >= flushAt) {
			flush();
		}
	}

	/**
	 * Send the buffer; on failure the events stay queued for the next flush.
	 * Listening seconds accumulated since the last emitted event ride on the
	 * last buffered one (its delta simply extends to the flush) — without
	 * this, every hidden-page flush would drop the tail a milestone never
	 * captured.
	 */
	function flush(): boolean {
		if (buffer.length === 0) {
			return false;
		}
		if (pendingSeconds > 0) {
			const last = buffer.at(-1);
			if (last) {
				last.seconds += Math.round(pendingSeconds);
			}
			pendingSeconds = 0;
		}
		let queued = false;
		try {
			queued = send(JSON.stringify({ events: buffer }));
		} catch {
			queued = false;
		}
		if (queued) {
			buffer = [];
		}
		return queued;
	}

	return {
		sessionId,
		/** First play emits `started`; later plays do not. */
		onPlay(): void {
			playing = true;
			if (!started) {
				started = true;
				push("started");
			}
		},
		onPause(): void {
			// Paused time never counts (design decision 6).
			playing = false;
		},
		/**
		 * One media timeupdate. `currentSec`/`durationSec` in seconds — the
		 * audio element's `currentTime`/`duration` as-is.
		 */
		onTimeUpdate(currentSec: number, durationSec: number): void {
			const delta = currentSec - lastPositionSec;
			lastPositionSec = currentSec;
			if (playing && delta > 0 && delta <= MAX_COUNTED_DELTA_SEC) {
				pendingSeconds += delta;
			}
			if (durationSec > 0 && currentSec <= durationSec) {
				maxRatio = Math.max(maxRatio, currentSec / durationSec);
				for (const milestone of LISTEN_MILESTONES) {
					if (!fired.has(milestone.type) && maxRatio >= milestone.at) {
						fired.add(milestone.type);
						push(milestone.type);
					}
				}
			}
		},
		/**
		 * Natural end: `completed` once — only after a real play, since
		 * completions are the gate's numerator over starts — carrying the
		 * seconds since the last milestone, and flushed immediately so the
		 * gate's denominator never depends on a hidden-page beacon.
		 */
		onEnded(): void {
			playing = false;
			if (!started || completed) {
				flush();
				return;
			}
			completed = true;
			push("completed");
			flush();
		},
		/** visibilitychange→hidden and pagehide: last chance before unload. */
		onHidden(): void {
			flush();
		},
		/** Send whatever is buffered now (exposed for tests; the flush points above cover production). */
		flush,
		/** Buffered events right now (test observation). */
		buffered(): readonly TrackedEvent[] {
			return buffer;
		},
		/** Wall-clock now, for tests that pin timestamps. */
		now,
	};
}

export type ListenTracker = ReturnType<typeof createListenTracker>;

/** The production transport: `navigator.sendBeacon`, failures swallowed. */
export function beaconSender(): (body: string) => boolean {
	return (body) => {
		try {
			return navigator.sendBeacon(LISTEN_ENDPOINT, body);
		} catch {
			// Queue-full or unsupported: reporting must never interrupt audio.
			return false;
		}
	};
}
