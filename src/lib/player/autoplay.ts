/**
 * End-of-episode decision and the sessionStorage handshake of the autoplay
 * handoff (add-audio-player task 1.3, design decisions 1 and 3) — pure
 * logic over a `Storage`-shaped interface.
 *
 * The handshake: before navigating to the next episode the player sets
 * `fab:autoplayNext`; the NEXT page's fresh player consumes the flag on
 * mount (read-and-clear, so a bfcache restore can never replay it) and
 * starts playback from zero. Navigation keeps the document alive, so the
 * listener's earlier gesture grants sticky activation and the programmatic
 * `play()` is allowed — nothing autoplays without a prior gesture in the
 * tab.
 *
 * "Stop after this episode" is the sleep menu's end-of-episode option
 * (`fab:stopAfter`): the baseline's "end of this episode" scenario — the
 * episode finishes and the next one does not start.
 */

import type { KeyValueStorage } from "./resume";

/** sessionStorage key: the autoplay handoff flag (set before navigating). */
export const AUTOPLAY_FLAG_KEY = "fab:autoplayNext";

/** sessionStorage key: the sleep menu's "end of this episode" choice. */
export const STOP_AFTER_KEY = "fab:stopAfter";

/** What the player does when an episode ends naturally. */
export type EndOfEpisodeAction = { action: "stop" } | { action: "navigate"; href: string };

/**
 * The decision at natural end: a chosen stop-after wins; otherwise a
 * playable next episode navigates; a locked or absent one stops QUIETLY —
 * no error sound, no abrupt interruption (the baseline "Next episode is
 * locked" scenario). The page resolves entitlements: `nextHref` is passed
 * only when the next chapter is free and has ready audio.
 */
export function decideEndOfEpisode(opts: {
	stopAfter: boolean;
	nextHref: string | null;
}): EndOfEpisodeAction {
	if (opts.stopAfter || opts.nextHref === null) {
		return { action: "stop" };
	}
	return { action: "navigate", href: opts.nextHref };
}

/** Whether "stop after this episode" is currently chosen. */
export function isStopAfterSet(storage: KeyValueStorage): boolean {
	return storage.getItem(STOP_AFTER_KEY) !== null;
}

/** Set or clear the "stop after this episode" choice (the sleep menu). */
export function setStopAfter(storage: KeyValueStorage, enabled: boolean): void {
	if (enabled) {
		storage.setItem(STOP_AFTER_KEY, "1");
	} else {
		storage.removeItem(STOP_AFTER_KEY);
	}
}

/** Arm the autoplay handoff for the next page (call right before navigating). */
export function requestAutoplay(storage: KeyValueStorage): void {
	storage.setItem(AUTOPLAY_FLAG_KEY, "1");
}

/**
 * Consume the handoff flag on mount: true exactly once — the flag is
 * cleared on read, so a bfcache restore of this page can never replay it
 * (design risk note: worst case is a missing autoplay, never an unwanted
 * one).
 */
export function consumeAutoplayFlag(storage: KeyValueStorage): boolean {
	const armed = storage.getItem(AUTOPLAY_FLAG_KEY) !== null;
	storage.removeItem(AUTOPLAY_FLAG_KEY);
	return armed;
}
