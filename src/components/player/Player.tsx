"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { beaconSender, createListenTracker, type ListenTracker } from "@/lib/player/analytics";
import {
	consumeAutoplayFlag,
	decideEndOfEpisode,
	isStopAfterSet,
	requestAutoplay,
	setStopAfter,
} from "@/lib/player/autoplay";
import {
	loadServerProgress,
	PROGRESS_SAVE_THROTTLE_MS,
	pickResumePosition,
	saveServerProgress,
	sendProgressBeacon,
} from "@/lib/player/progress-sync";
import {
	clearPosition,
	loadPosition,
	type StoredPosition,
	safeStorage,
	savePosition,
	shouldResume,
} from "@/lib/player/resume";
import {
	fadeVolume,
	rearmSleepDeadline,
	SLEEP_CHOICE_KEY,
	SLEEP_DEADLINE_KEY,
	SLEEP_MINUTES,
	sleepDeadlineMs,
	sleepRemainingMs,
} from "@/lib/player/sleep-timer";

/**
 * The bedtime player (add-audio-player tasks 2.1–2.3, design decisions
 * 1–5). Replaces `src/components/story/Player.tsx`'s native element:
 *
 * - a real `<audio preload="none" crossOrigin="anonymous">` stays in the
 *   document (Media Session and background playback drive off it; "text
 *   first" is preserved — no bytes flow until play) with CUSTOM controls
 *   replacing the browser chrome. `crossOrigin="anonymous"` is load-bearing:
 *   the free-chapter stream redirects to the cross-origin public bucket, and
 *   media fetched without a CORS approval outputs SILENCE through the Web
 *   Audio graph below (spec-mandated) — the element plays, time advances,
 *   nothing is audible. It needs the public buckets' CORS policy (runbook
 *   §audio-cors) to allow the site origins; without it the load would fail
 *   outright instead of playing silent;
 * - Media Session metadata and play/pause/seek handlers (decision 5) so the
 *   lock screen shows title, artwork and working controls;
 * - the sleep timer (off / 10 / 15 / 20 / 30 min / end of this episode)
 *   armed in sessionStorage (`fab:sleepDeadline`), re-armed with its
 *   remaining time across the autoplay transition, fading through a Web
 *   Audio gain in its last ~5 s (iOS ignores `audio.volume` — decision 2);
 * - resume from the device-local position store (decision 4);
 * - the autoplay handoff: on natural end the pure decision runs, navigation
 *   sets `fab:autoplayNext`, the next page's player consumes it on mount and
 *   starts from zero (decision 1). A locked or absent next episode stops
 *   quietly; "end of this episode" stops after this one.
 *
 * All strings arrive as props from the `player` message namespace — there is
 * no client-side next-intl provider (the catalog-browser pattern).
 */

/** Pre-formatted label strings the page passes down. */
export type PlayerStrings = {
	play: string;
	pause: string;
	seek: string;
	sleep: string;
	sleepOff: string;
	sleepMinutes: string;
	sleepEndOfEpisode: string;
	/** Shown after a natural end when the next episode is locked. */
	lockedNextHint: string;
	/** Shown when the audio element reports a load error; play is the retry. */
	audioError: string;
	narrationNote: string;
	fallback: string;
	/** ICU-free template "{current} of {total}" — the slider's aria-valuetext. */
	positionOf: string;
	/** The good-night close after a tale's natural end. */
	goodNight: string;
	/** The replay control's label in the good-night close. */
	listenAgain: string;
};

/**
 * The device-local position store, or null when the browser refuses storage
 * (blocked site data throws on the mere `window.localStorage` read).
 */
function deviceStorage() {
	return safeStorage(() => window.localStorage);
}

/** The Media Session actions this player registers (cleared on unmount). */
const MEDIA_SESSION_ACTIONS: readonly MediaSessionAction[] = [
	"play",
	"pause",
	"seekbackward",
	"seekforward",
	"seekto",
];

/** "m:ss", or "h:mm:ss" past an hour; "–:––" until the duration is known. */
function formatTime(totalSeconds: number): string {
	if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
		return "–:––";
	}
	const seconds = Math.floor(totalSeconds % 60);
	const minutes = Math.floor(totalSeconds / 60) % 60;
	const hours = Math.floor(totalSeconds / 3600);
	const paddedSeconds = String(seconds).padStart(2, "0");
	if (hours > 0) {
		return `${hours}:${String(minutes).padStart(2, "0")}:${paddedSeconds}`;
	}
	return `${minutes}:${paddedSeconds}`;
}

export function Player({
	assetId,
	chapterId,
	chapterI18nId,
	title,
	storyTitle,
	label,
	nextHref,
	lockedNextHref,
	artworkUrl,
	strings,
	durationS = null,
	endPresentation = "none",
}: {
	assetId: string;
	/** The resume key (one chapter language version row's id). */
	chapterId: string;
	/**
	 * The chapter LANGUAGE VERSION's id for listen analytics — what the
	 * rollup joins (`chapter_i18n.id`). Deliberately separate from
	 * `chapterId`: the resume store keeps its C07 key semantics while the
	 * events carry the row the aggregates actually reference.
	 */
	chapterI18nId: string;
	/** Episode/tale title — the Media Session metadata title. */
	title: string;
	/** Story title — the Media Session metadata artist. */
	storyTitle: string;
	label: string;
	/** The next FREE episode's href, or null (locked/absent → quiet stop). */
	nextHref: string | null;
	/**
	 * The next LOCKED episode's href when `nextHref` is null because of the
	 * paywall (null when the story simply has no next episode). A natural
	 * end then points at it instead of stopping silently — the 2026-11-28
	 * critique's P1: the free→paid boundary must answer "why did it stop?".
	 */
	lockedNextHref: string | null;
	/** The cover-convention artwork URL, or null until covers exist. */
	artworkUrl: string | null;
	strings: PlayerStrings;
	/**
	 * The finished narration's length from the server (refine-bedtime-ritual
	 * decision 5, player "Known length before playback"): shown at rest so
	 * the player never reads "0:00 / 0:00" — no audio is fetched for it.
	 */
	durationS?: number | null;
	/**
	 * What a NATURAL end shows (decision 6, player "Good-night close"):
	 * tales close with "goodnight"; book episodes ("none") end through
	 * autoplay or the locked stop. A sleep-timer stop is a pause, never this.
	 */
	endPresentation?: "goodnight" | "none";
}) {
	const router = useRouter();
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const audioCtxRef = useRef<AudioContext | null>(null);
	const gainRef = useRef<GainNode | null>(null);
	const webAudioFailedRef = useRef(false);
	const timerIntervalRef = useRef<number | null>(null);
	const sleepDeadlineRef = useRef<number | null>(null);
	const resumeAttemptedRef = useRef(false);
	const pendingResumeRef = useRef<StoredPosition | null>(null);
	const lastPositionStateAtRef = useRef(0);
	const mountedRef = useRef(false);
	// Server progress sync (add-free-accounts task 3.4, design decision 4):
	// signedInRef gates the save POSTs (anonymous visitors never fire them —
	// the mount GET's 401 decided that), lastServerSaveAtRef throttles them
	// to the device-local store's cadence.
	const signedInRef = useRef(false);
	const lastServerSaveAtRef = useRef(0);

	const [playing, setPlaying] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(0);
	const [lockedHintShown, setLockedHintShown] = useState(false);
	/** The good-night close is showing (a tale reached its natural end). */
	const [closed, setClosed] = useState(false);
	/** Audio is buffering (waiting) after a play request — the clock shows "…". */
	const [audioBusy, setAudioBusy] = useState(false);
	/** The audio element reported a load error — the line below the controls. */
	const [audioFailed, setAudioFailed] = useState(false);
	const [sleepChoice, setSleepChoice] = useState<string>("off");
	/** Seconds until the armed deadline — the visible countdown's source. */
	const [sleepRemainingS, setSleepRemainingS] = useState<number | null>(null);

	// -----------------------------------------------------------------
	// Volume application: Web Audio gain when the graph runs (iOS ignores
	// `audio.volume`), the volume property otherwise (decision 2).
	// -----------------------------------------------------------------
	const applyVolume = useCallback((volume: number) => {
		const audio = audioRef.current;
		if (!audio) {
			return;
		}
		const gain = gainRef.current;
		const ctx = audioCtxRef.current;
		if (gain && ctx && ctx.state === "running") {
			gain.gain.value = volume;
		} else {
			audio.volume = volume;
		}
	}, []);

	/**
	 * Build the gain graph once, inside the first play() gesture (iOS only
	 * creates/resumes an AudioContext under a user gesture). The element is
	 * re-routed permanently at creation, so this must succeed or be given up
	 * on entirely (fallback: the volume property, which fades everywhere
	 * except iOS).
	 */
	const ensureGainGraph = useCallback(() => {
		const audio = audioRef.current;
		if (!audio || gainRef.current || webAudioFailedRef.current) {
			return;
		}
		try {
			const Ctor =
				window.AudioContext ??
				(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
			if (!Ctor) {
				throw new Error("Web Audio unavailable");
			}
			const ctx = new Ctor();
			const source = ctx.createMediaElementSource(audio);
			const gain = ctx.createGain();
			source.connect(gain);
			gain.connect(ctx.destination);
			audioCtxRef.current = ctx;
			gainRef.current = gain;
			void ctx.resume().catch(() => {});
		} catch {
			webAudioFailedRef.current = true;
		}
	}, []);

	// -----------------------------------------------------------------
	// Sleep timer: arm / tick / disarm (decision 3)
	// -----------------------------------------------------------------
	const clearStoredDeadline = useCallback(() => {
		try {
			const storage = window.sessionStorage;
			storage.removeItem(SLEEP_DEADLINE_KEY);
			storage.removeItem(SLEEP_CHOICE_KEY);
		} catch {
			// storage unavailable (private mode): the timer just stays in memory
		}
	}, []);

	const stopTimerInterval = useCallback(() => {
		if (timerIntervalRef.current !== null) {
			window.clearInterval(timerIntervalRef.current);
			timerIntervalRef.current = null;
		}
	}, []);

	const restoreVolume = useCallback(() => {
		const gain = gainRef.current;
		if (gain) {
			gain.gain.value = 1;
		}
		if (audioRef.current) {
			audioRef.current.volume = 1;
		}
	}, []);

	const onTimerTick = useCallback(() => {
		const deadline = sleepDeadlineRef.current;
		const audio = audioRef.current;
		if (deadline === null || audio === null) {
			stopTimerInterval();
			return;
		}
		const remaining = sleepRemainingMs(deadline, Date.now());
		setSleepRemainingS(Math.max(0, Math.ceil(remaining / 1000)));
		applyVolume(fadeVolume(remaining));
		if (remaining <= 0) {
			// Expiry: stop, forget the timer, restore volume so the next play
			// is not silent.
			audio.pause();
			sleepDeadlineRef.current = null;
			clearStoredDeadline();
			stopTimerInterval();
			setSleepChoice("off");
			setSleepRemainingS(null);
			restoreVolume();
		}
	}, [applyVolume, clearStoredDeadline, restoreVolume, stopTimerInterval]);

	const armTimer = useCallback(
		(deadlineMs: number) => {
			sleepDeadlineRef.current = deadlineMs;
			stopTimerInterval();
			timerIntervalRef.current = window.setInterval(onTimerTick, 500);
		},
		[onTimerTick, stopTimerInterval],
	);

	const disarmTimer = useCallback(() => {
		sleepDeadlineRef.current = null;
		stopTimerInterval();
	}, [stopTimerInterval]);

	const onSleepChange = useCallback(
		(value: string) => {
			setSleepChoice(value);
			try {
				const storage = window.sessionStorage;
				if (value === "off") {
					disarmTimer();
					clearStoredDeadline();
					setStopAfter(storage, false);
					setSleepRemainingS(null);
				} else if (value === "end") {
					// "End of this episode": no deadline; the autoplay decision
					// reads fab:stopAfter and stops at the natural end.
					disarmTimer();
					clearStoredDeadline();
					setStopAfter(storage, true);
					setSleepRemainingS(null);
				} else {
					const minutes = Number(value);
					const deadline = sleepDeadlineMs({ kind: "minutes", minutes }, Date.now());
					setStopAfter(storage, false);
					if (deadline !== null) {
						storage.setItem(SLEEP_DEADLINE_KEY, String(deadline));
						storage.setItem(SLEEP_CHOICE_KEY, value);
						armTimer(deadline);
						setSleepRemainingS(Math.round((deadline - Date.now()) / 1000));
					}
				}
			} catch {
				// storage unavailable: timer works from memory for this tab only
				const minutes = Number(value);
				if (value !== "off" && value !== "end" && !Number.isNaN(minutes)) {
					const deadline = sleepDeadlineMs({ kind: "minutes", minutes }, Date.now());
					if (deadline !== null) {
						armTimer(deadline);
					}
				}
			}
		},
		[armTimer, clearStoredDeadline, disarmTimer],
	);

	// -----------------------------------------------------------------
	// Mount: consume the autoplay handoff, re-arm a stored sleep deadline
	// with its remaining time (ADDED "Sleep timer continuity"), restore the
	// stop-after choice, prefetch the next episode. Once per lifetime.
	// -----------------------------------------------------------------
	useEffect(() => {
		if (mountedRef.current) {
			return;
		}
		mountedRef.current = true;
		const audio = audioRef.current;
		if (!audio) {
			return;
		}
		try {
			const storage = window.sessionStorage;
			const storedDeadline = Number.parseInt(storage.getItem(SLEEP_DEADLINE_KEY) ?? "", 10);
			const deadline = rearmSleepDeadline(
				Number.isNaN(storedDeadline) ? null : storedDeadline,
				Date.now(),
			);
			if (deadline !== null) {
				armTimer(deadline);
				const storedChoice = storage.getItem(SLEEP_CHOICE_KEY);
				if (storedChoice !== null) {
					setSleepChoice(storedChoice);
				}
			} else if (storage.getItem(SLEEP_DEADLINE_KEY) !== null) {
				// An expired stored deadline must not survive into playback.
				storage.removeItem(SLEEP_DEADLINE_KEY);
				storage.removeItem(SLEEP_CHOICE_KEY);
			}
			if (isStopAfterSet(storage)) {
				setSleepChoice("end");
			}
			if (consumeAutoplayFlag(storage)) {
				// The autoplay handoff: start from zero — resume must NOT apply.
				resumeAttemptedRef.current = true;
				ensureGainGraph();
				void audio.play().catch(() => {});
			}
		} catch {
			// storage unavailable: first play simply starts from the top
		}
		if (nextHref !== null) {
			router.prefetch(nextHref);
		}
	}, [armTimer, ensureGainGraph, nextHref, router]);

	// -----------------------------------------------------------------
	// Unmount: stop the interval and release the audio graph.
	// -----------------------------------------------------------------
	useEffect(() => {
		return () => {
			if (timerIntervalRef.current !== null) {
				window.clearInterval(timerIntervalRef.current);
			}
			const ctx = audioCtxRef.current;
			if (ctx) {
				void ctx.close().catch(() => {});
			}
		};
	}, []);

	/** Media Session metadata and play/pause/seek handlers (decision 5). Best effort. */
	const updateMediaSession = useCallback(
		(audio: HTMLAudioElement) => {
			if (!("mediaSession" in navigator)) {
				return;
			}
			try {
				navigator.mediaSession.metadata = new MediaMetadata({
					title,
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

	// -----------------------------------------------------------------
	// Media element events.
	// -----------------------------------------------------------------
	useEffect(() => {
		const audio = audioRef.current;
		if (!audio) {
			return;
		}

		// The listen tracker (add-listen-tracking task 2.3): created per
		// episode — the autoplay handoff is a navigation, so the next episode
		// starts from a fresh tracker and session id (design decision 6).
		// Every send is fire-and-forget; a reporting failure never touches
		// playback (listening-analytics "Non-blocking reporting").
		const listenTracker: ListenTracker = createListenTracker({
			chapterI18nId,
			send: beaconSender(),
		});

		// Server progress sync (add-free-accounts task 3.4): one GET on
		// mount. 401 → signedIn=false, exactly today's device-local
		// behaviour (and no save POSTs ever fire). Otherwise the WINNER of
		// the device-local and server positions becomes the pending resume —
		// newest updatedAt wins; a server-absent position keeps the local
		// one, so a position earned anonymously survives the first sign-in.
		// Failures never disturb playback. The eligibility guards
		// (shouldResume) still apply at loadedmetadata, so a stored tail
		// position never resumes.
		signedInRef.current = false;
		lastServerSaveAtRef.current = 0;
		void (async () => {
			try {
				const local = loadPosition(deviceStorage(), chapterId);
				const { server, signedIn } = await loadServerProgress(chapterI18nId);
				signedInRef.current = signedIn;
				const winner = pickResumePosition(local, server);
				// A play that already started (autoplay handoff, or the user was
				// faster than the network) keeps its own resume decision.
				if (!resumeAttemptedRef.current && winner !== null) {
					pendingResumeRef.current = winner;
				}
			} catch {
				// the sync is best-effort; the device-local store still works
			}
		})();

		/** Best-effort server save: gated on the session, throttled unless forced. */
		const maybeSaveServer = (positionSec: number, force: boolean): void => {
			if (!signedInRef.current) {
				return;
			}
			const now = Date.now();
			if (!force && now - lastServerSaveAtRef.current < PROGRESS_SAVE_THROTTLE_MS) {
				return;
			}
			// Throttle by ATTEMPT (not success): a failed save is swallowed;
			// the next natural window carries the newer position anyway.
			lastServerSaveAtRef.current = now;
			void saveServerProgress(chapterI18nId, positionSec).catch(() => {});
		};

		const onLoadedMetadata = () => {
			setDuration(audio.duration);
			// Apply a pending resume now that the duration is known (with
			// preload="none" the metadata only arrives once play starts).
			const pending = pendingResumeRef.current;
			if (pending !== null && shouldResume(pending.positionSec, audio.duration)) {
				audio.currentTime = pending.positionSec;
			}
			pendingResumeRef.current = null;
		};
		const onPlay = () => {
			setPlaying(true);
			setClosed(false);
			listenTracker.onPlay();
			updateMediaSession(audio);
		};
		const onPause = () => {
			setPlaying(false);
			listenTracker.onPause();
			savePosition(deviceStorage(), chapterId, audio.currentTime, Date.now(), {
				force: true,
			});
			maybeSaveServer(audio.currentTime, true);
		};
		const onTimeUpdate = () => {
			setCurrentTime(audio.currentTime);
			listenTracker.onTimeUpdate(audio.currentTime, audio.duration);
			savePosition(deviceStorage(), chapterId, audio.currentTime, Date.now());
			maybeSaveServer(audio.currentTime, false);
			const now = Date.now();
			if (
				now - lastPositionStateAtRef.current >= 1000 &&
				"mediaSession" in navigator &&
				Number.isFinite(audio.duration) &&
				audio.duration > 0
			) {
				lastPositionStateAtRef.current = now;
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
		};
		const onEnded = () => {
			setPlaying(false);
			listenTracker.onPause();
			// Natural completion forgets the position (task 1.2).
			clearPosition(deviceStorage(), chapterId);
			// Completed flushes BEFORE the autoplay navigation below: the
			// beacon is queued synchronously, so it survives the unload.
			listenTracker.onEnded();
			try {
				const storage = window.sessionStorage;
				const decision = decideEndOfEpisode({
					stopAfter: isStopAfterSet(storage),
					nextHref,
				});
				setStopAfter(storage, false); // the choice is one-shot
				if (decision.action === "navigate") {
					requestAutoplay(storage);
					router.push(decision.href);
					return;
				}
			} catch {
				// storage unavailable: treat as a plain stop
			}
			// The good-night close (decision 6): the tale is over — no scroll, no
			// focus move (the play button stays mounted as "Listen again"),
			// nothing starts. The lock screen is told playback is done.
			if (endPresentation === "goodnight") {
				setClosed(true);
				try {
					if ("mediaSession" in navigator) {
						navigator.mediaSession.playbackState = "none";
					}
				} catch {
					// best effort
				}
			}
			// A quiet stop is only honest when there is nowhere to go. When the
			// story continues behind the paywall, say so and point at it — the
			// text on that page stays free (2026-11-28 critique, P1).
			if (lockedNextHref) {
				setLockedHintShown(true);
			}
		};
		const onPageHide = () => {
			listenTracker.onHidden();
			savePosition(deviceStorage(), chapterId, audio.currentTime, Date.now(), {
				force: true,
			});
			// Last-chance server flush via sendBeacon (the /api/listen
			// pattern): same-origin, the session cookie rides along. Signed-in
			// only — an anonymous beacon would just answer 401.
			if (signedInRef.current) {
				sendProgressBeacon(chapterI18nId, audio.currentTime);
			}
		};
		// Tab hidden (bedtime phone lock) — last flush before the page may
		// freeze; pagehide above covers the unload itself.
		const onVisibilityChange = () => {
			if (document.visibilityState === "hidden") {
				listenTracker.onHidden();
			}
		};

		audio.addEventListener("loadedmetadata", onLoadedMetadata);
		audio.addEventListener("play", onPlay);
		audio.addEventListener("pause", onPause);
		audio.addEventListener("timeupdate", onTimeUpdate);
		audio.addEventListener("ended", onEnded);
		// Buffering and failure feedback (the re-critique's P1: tapping play
		// into `preload="none"` must never look like a dead button).
		const onWaiting = () => setAudioBusy(true);
		const onPlaying = () => {
			setAudioBusy(false);
			setAudioFailed(false);
		};
		const onError = () => {
			setAudioBusy(false);
			setAudioFailed(true);
		};
		audio.addEventListener("waiting", onWaiting);
		audio.addEventListener("playing", onPlaying);
		audio.addEventListener("error", onError);
		window.addEventListener("pagehide", onPageHide);
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			// Client navigation mid-playback unmounts the element (which the
			// browser then pauses — but the pause listener is gone by then):
			// flush the listen events and keep the position, locally and on the
			// server, exactly as pagehide would. A natural end already cleared
			// the position and flushed, so an ended element is left alone.
			listenTracker.onHidden();
			if (!audio.ended && audio.currentTime > 0) {
				savePosition(deviceStorage(), chapterId, audio.currentTime, Date.now(), {
					force: true,
				});
				maybeSaveServer(audio.currentTime, true);
			}
			// The lock-screen controls must not keep driving a detached element.
			if ("mediaSession" in navigator) {
				for (const action of MEDIA_SESSION_ACTIONS) {
					try {
						navigator.mediaSession.setActionHandler(action, null);
					} catch {
						// an unsupported action throws; nothing was registered for it
					}
				}
			}
			audio.removeEventListener("loadedmetadata", onLoadedMetadata);
			audio.removeEventListener("play", onPlay);
			audio.removeEventListener("pause", onPause);
			audio.removeEventListener("timeupdate", onTimeUpdate);
			audio.removeEventListener("ended", onEnded);
			audio.removeEventListener("waiting", onWaiting);
			audio.removeEventListener("playing", onPlaying);
			audio.removeEventListener("error", onError);
			window.removeEventListener("pagehide", onPageHide);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [
		chapterId,
		chapterI18nId,
		nextHref,
		lockedNextHref,
		endPresentation,
		router,
		updateMediaSession,
	]);

	const onTogglePlay = useCallback(() => {
		const audio = audioRef.current;
		if (!audio) {
			return;
		}
		ensureGainGraph();
		// After a load error the element stays in the failed state until it is
		// reset — play doubles as the retry (the re-critique's P1).
		if (audio.error) {
			audio.load();
		}
		if (audio.paused) {
			if (closed) {
				// "Listen again" from the good-night close: from the top.
				setClosed(false);
				audio.currentTime = 0;
				setCurrentTime(0);
			}
			if (!resumeAttemptedRef.current) {
				resumeAttemptedRef.current = true;
				// The progress sync may already have decided the winner (local
				// vs server, add-free-accounts task 3.4); only fall back to the
				// device-local store when it has not.
				if (pendingResumeRef.current === null) {
					pendingResumeRef.current = loadPosition(deviceStorage(), chapterId);
				}
			}
			void audio.play().catch(() => {
				// a refused play (blocked media, policy) stays quiet
			});
		} else {
			audio.pause();
		}
	}, [chapterId, closed, ensureGainGraph]);

	const onSeek = useCallback((value: number) => {
		const audio = audioRef.current;
		if (!audio) {
			return;
		}
		audio.currentTime = value;
		setCurrentTime(value);
	}, []);

	// The known length: the element's once metadata arrived, else the
	// server's (decision 5). "At rest" = nothing played yet in this view.
	const knownDuration = duration > 0 ? duration : (durationS ?? 0);
	const atRest = !playing && currentTime === 0 && duration === 0;
	const seekMax = knownDuration > 0 ? knownDuration : 1;
	const sliderValue = knownDuration > 0 ? Math.min(currentTime, knownDuration) : 0;
	const playLabel = closed ? strings.listenAgain : playing ? strings.pause : strings.play;

	return (
		<section aria-label={label} className="my-3" aria-busy={audioBusy || undefined}>
			{/* crossOrigin="anonymous": without a CORS-approved fetch the Web Audio gain graph (created on first play) MUST output silence for cross-origin media — see the component docblock. */}
			{/* biome-ignore lint/a11y/useMediaCaption: narration audio has no caption track yet — the editorial-format change owns transcripts/captions; the AI-narration note stays visible below. */}
			<audio
				preload="none"
				crossOrigin="anonymous"
				src={`/api/stream/${assetId}`}
				ref={audioRef}
				className="hidden"
			>
				{strings.fallback}
			</audio>
			{/* Play is the page's one solid round control (DESIGN.md, refine-
			    bedtime-ritual decision 4): 56 px ink, white glyph — the
			    dominant object the parent's thumb finds in the dark. */}
			<div className="flex items-center gap-4">
				<button
					type="button"
					onClick={onTogglePlay}
					aria-label={playLabel}
					data-testid="player-play"
					className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-neutral-900 bg-neutral-900 text-white transition-colors hover:bg-neutral-700"
				>
					{closed ? (
						<svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor">
							<path d="M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z" />
						</svg>
					) : playing ? (
						<svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor">
							<rect x="6" y="5" width="4" height="14" />
							<rect x="14" y="5" width="4" height="14" />
						</svg>
					) : (
						<svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor">
							<path d="M8 5v14l11-7z" />
						</svg>
					)}
				</button>
				<div className="min-w-0 flex-1">
					{/* The good-night close lives in a polite live region that is
					    always mounted, so its arrival is announced without moving
					    focus (player "Good-night close"). */}
					<p
						aria-live="polite"
						className="text-base text-neutral-700"
						data-testid="player-goodnight"
					>
						{closed ? strings.goodNight : ""}
					</p>
					{!closed && (
						<div className="flex items-center gap-3">
							<input
								type="range"
								min={0}
								max={seekMax}
								step={1}
								value={sliderValue}
								onChange={(event) => onSeek(Number(event.currentTarget.value))}
								aria-label={strings.seek}
								aria-valuetext={strings.positionOf
									.replace("{current}", formatTime(currentTime))
									.replace("{total}", formatTime(knownDuration > 0 ? knownDuration : Number.NaN))}
								className="h-11 min-w-0 flex-1 accent-current"
							/>
							<span
								className="shrink-0 text-sm tabular-nums text-neutral-600"
								aria-hidden="true"
								data-testid="player-time"
							>
								{atRest
									? formatTime(knownDuration > 0 ? knownDuration : Number.NaN)
									: `${audioBusy ? "…" : formatTime(currentTime)} / ${formatTime(
											knownDuration > 0 ? knownDuration : Number.NaN,
										)}`}
							</span>
						</div>
					)}
				</div>
			</div>
			{/* Secondary row: the sleep timer, quiet (14 px Ink Soft). The armed
			    countdown is visual sugar, aria-hidden so the select's accessible
			    name stays stable. */}
			<div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
				<label htmlFor="sleep-select" className="text-sm text-neutral-500">
					{strings.sleep}
					{sleepRemainingS !== null && (
						<span className="tabular-nums" aria-hidden="true">
							{" · "}
							{formatTime(sleepRemainingS)}
						</span>
					)}
				</label>
				<select
					id="sleep-select"
					value={sleepChoice}
					onChange={(event) => onSleepChange(event.currentTarget.value)}
					className="min-h-11 rounded border border-neutral-300 bg-transparent px-2 text-sm text-neutral-600"
				>
					<option value="off">{strings.sleepOff}</option>
					{SLEEP_MINUTES.map((minutes) => (
						<option key={minutes} value={String(minutes)}>
							{strings.sleepMinutes.replace("{minutes}", String(minutes))}
						</option>
					))}
					<option value="end">{strings.sleepEndOfEpisode}</option>
				</select>
			</div>
			{lockedHintShown && lockedNextHref && (
				<p role="status" className="mt-2 text-sm text-neutral-600">
					<Link href={lockedNextHref} className="hover:underline">
						{strings.lockedNextHint}
					</Link>
				</p>
			)}
			{audioFailed && (
				<p role="alert" className="mt-2 text-sm text-neutral-500">
					{strings.audioError}
				</p>
			)}
			<p className="mt-1 text-xs text-neutral-500">{strings.narrationNote}</p>
		</section>
	);
}
