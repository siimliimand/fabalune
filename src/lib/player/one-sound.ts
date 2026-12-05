/**
 * One sound at a time (add-voice-sample task 4.2, design decision 3): the
 * home page can hold TWO players — tonight's episode and the voice sample —
 * and they must never play together. The whole contract is one page-level
 * CustomEvent: whichever element starts playing announces itself, and the
 * other pauses on the other's announcement. No shared state, no context, no
 * store — the two components are unrelated client trees on one document.
 *
 * Pure and client-safe: no React, no next-intl, no DOM beyond the event
 * target. Pinned by tests/unit/one-sound.test.ts and covered end to end by
 * e2e/voice-sample.spec.ts.
 */

/** The page-level event both page players announce and listen for. */
export const PLAY_EVENT = "fabaluna:play";

/** Which page player announced itself. */
export type PlayEventSource = "episode" | "sample";

/**
 * The dispatch/listen target. Production is `window` (one document, one
 * player of each kind); tests point this at a bare EventTarget because the
 * unit project runs in plain node with no `window`. Set only through
 * {@link setPlayEventTargetForTests}.
 */
let targetOverride: EventTarget | null = null;

function getTarget(): EventTarget {
	if (targetOverride !== null) {
		return targetOverride;
	}
	return window;
}

/**
 * Test-only seam: route the contract to a stub EventTarget (null restores
 * the production `window`). Returns the previous override so a caller can
 * restore it exactly.
 */
export function setPlayEventTargetForTests(target: EventTarget | null): EventTarget | null {
	const previous = targetOverride;
	targetOverride = target;
	return previous;
}

/**
 * Announce that `source` just started playing. Every OTHER page player
 * pauses on this; the announcer's own listener ignores it.
 */
export function announcePlayback(source: PlayEventSource): void {
	getTarget().dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: { source } }));
}

/**
 * Subscribe on behalf of `source`: `pause` runs when any OTHER source
 * announces playback, never for `source`'s own announcements. Returns the
 * cleanup — a stable function, returned from a React effect as-is.
 */
export function onOtherPlayback(source: PlayEventSource, pause: () => void): () => void {
	const listener = (event: Event): void => {
		const detail = (event as CustomEvent<{ source: PlayEventSource }>).detail;
		if (detail?.source !== source) {
			pause();
		}
	};
	getTarget().addEventListener(PLAY_EVENT, listener);
	return () => {
		getTarget().removeEventListener(PLAY_EVENT, listener);
	};
}
