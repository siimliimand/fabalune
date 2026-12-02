"use client";

import { useCallback } from "react";

/**
 * The Media Session (lock-screen / headset controls) side of the player,
 * split out of Player.tsx (fix-site-review-findings 2.7) with no behaviour
 * change: metadata and play/pause/seek handlers, the throttled position
 * state, the "done" marker and the unmount cleanup. Every call is best
 * effort — a browser without (full) Media Session keeps working in-page.
 */

/** The Media Session actions this player registers (cleared on unmount). */
const MEDIA_SESSION_ACTIONS: readonly MediaSessionAction[] = [
	"play",
	"pause",
	"seekbackward",
	"seekforward",
	"seekto",
];

/** Tell the lock screen playback is done (best effort). */
export function markMediaSessionDone(): void {
	try {
		if ("mediaSession" in navigator) {
			navigator.mediaSession.playbackState = "none";
		}
	} catch {
		// best effort
	}
}

/** Publish the position to the lock-screen scrubber (best effort). */
export function publishMediaPosition(audio: HTMLAudioElement): void {
	try {
		navigator.mediaSession.setPositionState({
			duration: audio.duration,
			position: Math.min(audio.currentTime, audio.duration),
		});
	} catch {
		// position state is best-effort; a refusing browser loses only
		// the lock-screen scrubber's truthfulness
	}
}

/** Whether the browser has a Media Session at all. */
export function hasMediaSession(): boolean {
	return "mediaSession" in navigator;
}

/** The lock-screen controls must not keep driving a detached element. */
export function clearMediaSessionHandlers(): void {
	if (!("mediaSession" in navigator)) {
		return;
	}
	for (const action of MEDIA_SESSION_ACTIONS) {
		try {
			navigator.mediaSession.setActionHandler(action, null);
		} catch {
			// an unsupported action throws; nothing was registered for it
		}
	}
}

/** Media Session metadata and play/pause/seek handlers (decision 5). Best effort. */
export function useMediaSession(input: {
	title: string;
	storyTitle: string;
	artworkUrl: string | null | undefined;
}) {
	const { title, storyTitle, artworkUrl } = input;
	return useCallback(
		(audio: HTMLAudioElement, titleOverride?: string) => {
			if (!("mediaSession" in navigator)) {
				return;
			}
			try {
				navigator.mediaSession.metadata = new MediaMetadata({
					title: titleOverride ?? title,
					artist: storyTitle,
					album: "Fabaluna",
					artwork: artworkUrl ? [{ src: artworkUrl, sizes: "512x512", type: "image/webp" }] : [],
				});
				navigator.mediaSession.setActionHandler("play", () => {
					void audio.play().catch(() => {});
				});
				navigator.mediaSession.setActionHandler("pause", () => {
					audio.pause();
				});
				navigator.mediaSession.setActionHandler("seekbackward", (details) => {
					audio.currentTime = Math.max(0, audio.currentTime - (details.seekOffset ?? 10));
				});
				navigator.mediaSession.setActionHandler("seekforward", (details) => {
					audio.currentTime = Math.min(
						audio.duration || Number.POSITIVE_INFINITY,
						audio.currentTime + (details.seekOffset ?? 10),
					);
				});
				navigator.mediaSession.setActionHandler("seekto", (details) => {
					if ("seekTime" in details && typeof details.seekTime === "number") {
						audio.currentTime = details.seekTime;
					}
				});
			} catch {
				// a browser without (full) Media Session keeps working in-page
			}
		},
		[artworkUrl, storyTitle, title],
	);
}
