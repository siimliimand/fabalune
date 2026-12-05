"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	type MouseEvent as ReactMouseEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { beaconSender, createListenTracker, type ListenTracker } from "@/lib/player/analytics";
import {
	consumeAutoplayFlag,
	decideEndOfEpisode,
	isStopAfterSet,
	requestAutoplay,
	setStopAfter,
} from "@/lib/player/autoplay";
import {
	BEDTIME_MUSIC_ENDPOINT,
	type BedtimeMusicTrack,
	createMusicBudget,
	loadMusicChoice,
	MUSIC_FADE_MS,
	MUSIC_MINUTES,
	type MusicBudget,
	musicChoiceLabel,
	parseBedtimeMusicResponse,
	STOP_MUSIC_FADE_MS,
	saveMusicChoice,
	shouldStartMusic,
} from "@/lib/player/bedtime-music";
import { announcePlayback, onOtherPlayback } from "@/lib/player/one-sound";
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
	skipPosition,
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
import { volumeIsSettable } from "@/lib/player/volume-support";
import {
	clearMediaSessionHandlers,
	hasMediaSession,
	markMediaSessionDone,
	publishMediaPosition,
	useMediaSession,
} from "./use-media-session";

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
 *   quietly; "end of this episode" stops after this one;
 * - bedtime music after the story (add-audio-bookends, owner decision
 *   2026-12-02; rules in src/lib/player/bedtime-music.ts): when a file ends
 *   and nothing else starts (a tale, stop-after, a locked or last episode),
 *   the SAME element swaps its src to the shared looping track — iOS keeps a
 *   playing element alive on a locked screen but often refuses to start a
 *   second one from `ended` — and plays it for the parent's chosen minutes
 *   (device-local, default 10, Off available), fading out over the last
 *   10 s. While in music mode (`modeRef`) every story handler — analytics,
 *   resume saving, progress sync, autoplay, the ended→close logic — ignores
 *   the element's events; the story's completion was sent before the swap.
 *   The music never plays when autoplay starts the next episode.
 *
 * All strings arrive as props from the `player` message namespace — there is
 * no client-side next-intl provider (the catalog-browser pattern).
 */

/** The on-page skip controls' step (fix-site-review-findings 4.4). */
const SKIP_SECONDS = 15;

/** Pre-formatted label strings the page passes down. */
export type PlayerStrings = {
	play: string;
	pause: string;
	/** The play control's label while a saved position waits to be resumed. */
	resume: string;
	/** The −15 s / +15 s skip controls' labels. */
	skipBack: string;
	skipForward: string;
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
	/** The control that fades out the bedtime music. */
	stopMusic: string;
	/** The "music after the story" choice's label. */
	musicAfterStory: string;
	/** Its "Off" option. */
	musicOff: string;
	/** "{hours} h" — music choices from one hour up. */
	musicHours: string;
	/** The Media Session title (and status line) while the music plays. */
	bedtimeMusic: string;
};

/**
 * The device-local position store, or null when the browser refuses storage
 * (blocked site data throws on the mere `window.localStorage` read).
 */
function deviceStorage() {
	return safeStorage(() => window.localStorage);
}

/** "m:ss", or "h:mm:ss" past an hour; "–:––" until the duration is known. */
/** Skip glyph: a circular arrow (counter-clockwise for back), `currentColor`. */
function SkipGlyph({ direction }: { direction: "back" | "forward" }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			className={`h-5 w-5${direction === "forward" ? " -scale-x-100" : ""}`}
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M4 12a8 8 0 1 0 2.4-5.7" />
			<path d="M4 3v4h4" />
		</svg>
	);
}

/**
 * A compact select: the visible part is a 32 px hairline chip (glyph, the
 * label from `sm` up, the chosen value, a chevron); the real native
 * `<select>` lies transparent over a 44 px hit area, so the platform picker,
 * keyboard use and the accessible name (`aria-label`) are untouched. The
 * chip draws the focus ring the invisible select cannot show.
 */
function ChipSelect({
	id,
	label,
	glyph,
	value,
	onChange,
	options,
	extra = null,
}: {
	id: string;
	label: string;
	glyph: ReactNode;
	value: string;
	onChange: (value: string) => void;
	options: { value: string; label: string }[];
	extra?: string | null;
}) {
	const current = options.find((option) => option.value === value)?.label ?? "";
	return (
		<div className="group relative inline-flex h-11 items-center">
			<span
				aria-hidden="true"
				className="inline-flex h-8 items-center gap-1.5 rounded border border-neutral-500 px-2 text-sm text-neutral-600 transition-colors group-hover:bg-neutral-100 group-has-[select:focus-visible]:outline-2 group-has-[select:focus-visible]:outline-offset-2"
			>
				<span className="text-neutral-500">{glyph}</span>
				<span className="hidden text-neutral-500 sm:inline">{label}</span>
				<span className="font-medium whitespace-nowrap">{current}</span>
				{extra !== null && <span className="tabular-nums text-neutral-500">· {extra}</span>}
				<svg
					aria-hidden="true"
					viewBox="0 0 24 24"
					className="h-3.5 w-3.5 text-neutral-500"
					fill="none"
					stroke="currentColor"
					strokeWidth="2.5"
					strokeLinecap="round"
					strokeLinejoin="round"
				>
					<path d="m6 9 6 6 6-6" />
				</svg>
			</span>
			<select
				id={id}
				aria-label={label}
				value={value}
				onChange={(event) => onChange(event.currentTarget.value)}
				className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
			>
				{options.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
		</div>
	);
}

/** The bedtime crescent, small, for the sleep-timer label. */
function MoonGlyph() {
	return (
		<svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
			<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
		</svg>
	);
}

/** A music note, for the music-after-the-story label. */
function NoteGlyph() {
	return (
		<svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
			<path d="M9 18.5V6l11-2.5v12.2a3 3 0 1 1-2-2.8V7.1L11 8.7v9.9a3 3 0 1 1-2-2.8z" />
		</svg>
	);
}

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
	/** No gain graph: the volume property works here, or Web Audio failed. */
	const noGainGraphRef = useRef(false);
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
	// Bedtime music (see the docblock): which src the element plays, the
	// track, the parent's minutes, the played-time budget, the tick interval,
	// the "Stop music" fade deadline and whether the music has finished.
	const modeRef = useRef<"story" | "music">("story");
	const musicTrackRef = useRef<BedtimeMusicTrack | null>(null);
	const musicMinutesRef = useRef(0);
	const musicBudgetRef = useRef<MusicBudget | null>(null);
	const musicIntervalRef = useRef<number | null>(null);
	const stopFadeDeadlineRef = useRef<number | null>(null);
	const musicDoneRef = useRef(false);
	const playButtonRef = useRef<HTMLButtonElement | null>(null);

	const [playing, setPlaying] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	/** A saved position that will resume on play (shown at rest), else null. */
	const [resumeAtS, setResumeAtS] = useState<number | null>(null);
	const [duration, setDuration] = useState(0);
	const [lockedHintShown, setLockedHintShown] = useState(false);
	/** The good-night close is showing (a tale reached its natural end). */
	const [closed, setClosed] = useState(false);
	/** The configured music track, or null (the feature is hidden). */
	const [musicTrack, setMusicTrack] = useState<BedtimeMusicTrack | null>(null);
	/** The parent's "music after the story" minutes; 0 = Off. */
	const [musicMinutes, setMusicMinutes] = useState(0);
	/** Music mode: null (story), "on" (playing or paused), "done" (stopped). */
	const [musicPhase, setMusicPhase] = useState<"on" | "done" | null>(null);
	/** "Stop music" was pressed and its fade is running. */
	const [stoppingMusic, setStoppingMusic] = useState(false);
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
	 * creates/resumes an AudioContext under a user gesture) — and ONLY where
	 * `audio.volume` writes are ignored (iOS). Everywhere else the element
	 * stays plain and fades through the volume property: Android treats a
	 * plain media element as ordinary media playback, which helps it survive
	 * a locked screen (src/lib/player/volume-support.ts). The element is
	 * re-routed permanently at creation, so this must succeed or be given up
	 * on entirely (fallback: the volume property).
	 */
	const ensureGainGraph = useCallback(() => {
		const audio = audioRef.current;
		if (!audio || gainRef.current || noGainGraphRef.current) {
			return;
		}
		if (volumeIsSettable(new Audio())) {
			noGainGraphRef.current = true;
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
			noGainGraphRef.current = true;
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

	/**
	 * The volume right now: the lowest of every running fade — the sleep
	 * timer's, the music's end-of-time fade and the "Stop music" fade — so
	 * two fades never fight over the gain.
	 */
	const volumeNow = useCallback((): number => {
		const now = Date.now();
		let volume = 1;
		const sleepDeadline = sleepDeadlineRef.current;
		if (sleepDeadline !== null) {
			volume = Math.min(volume, fadeVolume(sleepRemainingMs(sleepDeadline, now)));
		}
		const budget = musicBudgetRef.current;
		if (modeRef.current === "music" && budget !== null) {
			volume = Math.min(volume, fadeVolume(budget.remainingMs(now), MUSIC_FADE_MS));
		}
		const stopDeadline = stopFadeDeadlineRef.current;
		if (stopDeadline !== null) {
			volume = Math.min(volume, fadeVolume(stopDeadline - now, STOP_MUSIC_FADE_MS));
		}
		return volume;
	}, []);

	/**
	 * The music is over (its time ran out, "Stop music", the sleep timer, a
	 * load error): pause, restore the volume for the next play, keep the
	 * element in music mode ("done") so no story handler sees its events.
	 * The good-night close, if showing, stays.
	 */
	const finishMusic = useCallback(() => {
		if (musicIntervalRef.current !== null) {
			window.clearInterval(musicIntervalRef.current);
			musicIntervalRef.current = null;
		}
		stopFadeDeadlineRef.current = null;
		musicDoneRef.current = true;
		const audio = audioRef.current;
		if (audio && !audio.paused) {
			audio.pause();
		}
		restoreVolume();
		setMusicPhase("done");
		setStoppingMusic(false);
		markMediaSessionDone();
	}, [restoreVolume]);

	/** One music tick (interval + timeupdate): fade, and stop at the end. */
	const musicTick = useCallback(() => {
		const budget = musicBudgetRef.current;
		if (modeRef.current !== "music" || budget === null || musicDoneRef.current) {
			return;
		}
		const now = Date.now();
		applyVolume(volumeNow());
		const stopDeadline = stopFadeDeadlineRef.current;
		if (budget.remainingMs(now) <= 0 || (stopDeadline !== null && stopDeadline <= now)) {
			finishMusic();
		}
	}, [applyVolume, finishMusic, volumeNow]);

	const onTimerTick = useCallback(() => {
		const deadline = sleepDeadlineRef.current;
		const audio = audioRef.current;
		if (deadline === null || audio === null) {
			stopTimerInterval();
			return;
		}
		const remaining = sleepRemainingMs(deadline, Date.now());
		setSleepRemainingS(Math.max(0, Math.ceil(remaining / 1000)));
		applyVolume(volumeNow());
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
			// A fixed timer expiring during the music stops the music too.
			if (modeRef.current === "music") {
				finishMusic();
			}
		}
	}, [applyVolume, clearStoredDeadline, finishMusic, restoreVolume, stopTimerInterval, volumeNow]);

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
		// Bedtime music: the parent's device-local choice and the shared
		// track. A failed or malformed answer simply hides the feature.
		const minutes = loadMusicChoice(safeStorage(() => window.localStorage));
		musicMinutesRef.current = minutes;
		setMusicMinutes(minutes);
		void fetch(BEDTIME_MUSIC_ENDPOINT)
			.then((response) => (response.ok ? response.json() : null))
			.then((body: unknown) => {
				const track = parseBedtimeMusicResponse(body);
				musicTrackRef.current = track;
				setMusicTrack(track);
			})
			.catch(() => {
				// no music: the feature stays hidden
			});
	}, [armTimer, ensureGainGraph, nextHref, router]);

	// -----------------------------------------------------------------
	// Unmount: stop the interval and release the audio graph.
	// -----------------------------------------------------------------
	useEffect(() => {
		return () => {
			if (timerIntervalRef.current !== null) {
				window.clearInterval(timerIntervalRef.current);
			}
			if (musicIntervalRef.current !== null) {
				window.clearInterval(musicIntervalRef.current);
			}
			const ctx = audioCtxRef.current;
			if (ctx) {
				void ctx.close().catch(() => {});
			}
		};
	}, []);

	// -----------------------------------------------------------------
	// One sound at a time (add-voice-sample task 4.2, design decision 3):
	// the home page's voice sample starting pauses this player through the
	// page-level event. Both components subscribe on their own — no shared
	// state; the pause runs only while this element is actually playing.
	// -----------------------------------------------------------------
	useEffect(
		() =>
			onOtherPlayback("episode", () => {
				const audio = audioRef.current;
				if (audio && !audio.paused) {
					audio.pause();
				}
			}),
		[],
	);

	const updateMediaSession = useMediaSession({ title, storyTitle, artworkUrl });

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
					// Show it before play: "Resume" and "pos / total" at rest, only
					// when the same eligibility the load applies would resume it.
					if (shouldResume(winner.positionSec, durationS ?? Number.POSITIVE_INFINITY)) {
						setResumeAtS(winner.positionSec);
					}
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

		/**
		 * Swap the element to the bedtime music (the story's `ended` already
		 * sent its completion and cleared its position).
		 */
		const startMusic = (track: BedtimeMusicTrack) => {
			modeRef.current = "music";
			musicDoneRef.current = false;
			stopFadeDeadlineRef.current = null;
			musicBudgetRef.current = createMusicBudget(musicMinutesRef.current);
			setMusicPhase("on");
			setStoppingMusic(false);
			audio.loop = true;
			audio.src = track.url;
			updateMediaSession(audio, strings.bedtimeMusic);
			if (musicIntervalRef.current !== null) {
				window.clearInterval(musicIntervalRef.current);
			}
			musicIntervalRef.current = window.setInterval(musicTick, 250);
			void audio.play().catch(() => {
				finishMusic();
			});
		};
		const inMusic = () => modeRef.current === "music";

		const onLoadedMetadata = () => {
			if (inMusic()) {
				return;
			}
			setDuration(audio.duration);
			// Apply a pending resume now that the duration is known (with
			// preload="none" the metadata only arrives once play starts).
			const pending = pendingResumeRef.current;
			if (pending !== null && shouldResume(pending.positionSec, audio.duration)) {
				audio.currentTime = pending.positionSec;
			}
			pendingResumeRef.current = null;
			setResumeAtS(null);
		};
		const onPlay = () => {
			// One sound at a time (add-voice-sample task 4.2): this element
			// playing — story or bedtime music — pauses the home page's voice
			// sample through the shared page event.
			announcePlayback("episode");
			setPlaying(true);
			if (inMusic()) {
				if (musicDoneRef.current) {
					// The music is over; a lock-screen play does not revive it.
					audio.pause();
					return;
				}
				musicBudgetRef.current?.onPlay(Date.now());
				updateMediaSession(audio, strings.bedtimeMusic);
				return;
			}
			setClosed(false);
			listenTracker.onPlay();
			updateMediaSession(audio);
		};
		const onPause = () => {
			setPlaying(false);
			if (inMusic()) {
				// A lock-screen pause suspends the music's time budget.
				musicBudgetRef.current?.onPause(Date.now());
				return;
			}
			listenTracker.onPause();
			savePosition(deviceStorage(), chapterId, audio.currentTime, Date.now(), {
				force: true,
			});
			maybeSaveServer(audio.currentTime, true);
		};
		const onTimeUpdate = () => {
			if (inMusic()) {
				musicTick(); // throttled intervals in background tabs
				return;
			}
			setCurrentTime(audio.currentTime);
			listenTracker.onTimeUpdate(audio.currentTime, audio.duration);
			savePosition(deviceStorage(), chapterId, audio.currentTime, Date.now());
			maybeSaveServer(audio.currentTime, false);
			const now = Date.now();
			if (
				now - lastPositionStateAtRef.current >= 1000 &&
				hasMediaSession() &&
				Number.isFinite(audio.duration) &&
				audio.duration > 0
			) {
				lastPositionStateAtRef.current = now;
				publishMediaPosition(audio);
			}
		};
		const onEnded = () => {
			if (inMusic()) {
				return; // the music loops; nothing of the story's applies
			}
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
					// Autoplay: the next episode starts — never the music.
					requestAutoplay(storage);
					router.push(decision.href);
					return;
				}
			} catch {
				// storage unavailable: treat as a plain stop
			}
			// Nothing else starts: the bedtime music, unless the parent chose
			// Off or no track is configured.
			const track = musicTrackRef.current;
			const music =
				track !== null &&
				shouldStartMusic({ track, minutes: musicMinutesRef.current, endAction: "stop" });
			// The good-night close (decision 6): the tale is over — no scroll, no
			// focus move (the play button stays mounted as "Listen again"),
			// nothing else starts. The lock screen is told playback is done
			// unless the music now plays.
			if (endPresentation === "goodnight") {
				setClosed(true);
				if (!music) {
					markMediaSessionDone();
				}
			}
			// A quiet stop is only honest when there is nowhere to go. When the
			// story continues behind the paywall, say so and point at it — the
			// text on that page stays free (2026-11-28 critique, P1).
			if (lockedNextHref) {
				setLockedHintShown(true);
			}
			if (music && track !== null) {
				startMusic(track);
			}
		};
		const onPageHide = () => {
			listenTracker.onHidden();
			if (inMusic()) {
				return; // the story's position was settled at its end
			}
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
			if (inMusic()) {
				// The music failed to load: end it quietly — the story is over.
				finishMusic();
				return;
			}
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
			if (!inMusic() && !audio.ended && audio.currentTime > 0) {
				savePosition(deviceStorage(), chapterId, audio.currentTime, Date.now(), {
					force: true,
				});
				maybeSaveServer(audio.currentTime, true);
			}
			// The lock-screen controls must not keep driving a detached element.
			clearMediaSessionHandlers();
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
		finishMusic,
		musicTick,
		router,
		strings.bedtimeMusic,
		updateMediaSession,
		durationS,
	]);

	/** Leave music mode: the element takes the story's src back. */
	const exitMusic = useCallback(() => {
		const audio = audioRef.current;
		if (musicIntervalRef.current !== null) {
			window.clearInterval(musicIntervalRef.current);
			musicIntervalRef.current = null;
		}
		stopFadeDeadlineRef.current = null;
		musicBudgetRef.current = null;
		musicDoneRef.current = false;
		modeRef.current = "story";
		setMusicPhase(null);
		setStoppingMusic(false);
		restoreVolume();
		if (audio) {
			audio.loop = false;
			audio.src = `/api/stream/${assetId}`;
		}
	}, [assetId, restoreVolume]);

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
		if (closed || (modeRef.current === "music" && musicDoneRef.current)) {
			// "Listen again" from the good-night close (or Play after a book
			// episode's music): the story from the top — back to its src when
			// the music took the element.
			if (modeRef.current === "music") {
				exitMusic();
			}
			setClosed(false);
			resumeAttemptedRef.current = true;
			pendingResumeRef.current = null;
			audio.currentTime = 0;
			setCurrentTime(0);
			void audio.play().catch(() => {});
			return;
		}
		if (audio.paused) {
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
	}, [chapterId, closed, ensureGainGraph, exitMusic]);

	/**
	 * "Stop music": the sleep-timer fade curve over a short window, then the
	 * music ends (the close, if any, stays). Paused music just ends.
	 */
	const onStopMusic = useCallback(
		(event: ReactMouseEvent<HTMLButtonElement>) => {
			const audio = audioRef.current;
			if (!audio || modeRef.current !== "music" || musicDoneRef.current) {
				return;
			}
			// The control disappears once pressed: keep the keyboard user's
			// place on the play/replay control instead of dropping to <body>.
			if (document.activeElement === event.currentTarget) {
				playButtonRef.current?.focus({ preventScroll: true });
			}
			if (audio.paused) {
				finishMusic();
				return;
			}
			setStoppingMusic(true);
			stopFadeDeadlineRef.current = Date.now() + STOP_MUSIC_FADE_MS;
		},
		[finishMusic],
	);

	const onMusicChoice = useCallback(
		(value: string) => {
			const minutes = value === "off" ? 0 : Number(value);
			musicMinutesRef.current = minutes;
			setMusicMinutes(minutes);
			saveMusicChoice(
				safeStorage(() => window.localStorage),
				minutes,
			);
			// Music already playing: the new length applies to it now, not only
			// to the next story's end (counted from the music's start; shorter
			// than what has played, or Off, fades out over the usual window).
			const budget = musicBudgetRef.current;
			if (modeRef.current === "music" && budget !== null && !musicDoneRef.current) {
				budget.setMinutes(minutes, Date.now(), MUSIC_FADE_MS);
				musicTick();
			}
		},
		[musicTick],
	);

	const onSeek = useCallback((value: number) => {
		const audio = audioRef.current;
		if (!audio) {
			return;
		}
		audio.currentTime = value;
		setCurrentTime(value);
	}, []);

	const onSkip = useCallback((deltaS: number) => {
		const audio = audioRef.current;
		if (!audio || modeRef.current === "music") {
			return;
		}
		const next = skipPosition(audio.currentTime, deltaS, audio.duration);
		audio.currentTime = next;
		setCurrentTime(next);
	}, []);

	// The known length: the element's once metadata arrived, else the
	// server's (decision 5). "At rest" = nothing played yet in this view.
	const knownDuration = duration > 0 ? duration : (durationS ?? 0);
	const atRest = !playing && currentTime === 0 && duration === 0;
	const seekMax = knownDuration > 0 ? knownDuration : 1;
	const sliderValue = knownDuration > 0 ? Math.min(currentTime, knownDuration) : 0;
	const resumeShown = resumeAtS !== null && atRest && !closed;
	const playLabel = closed
		? strings.listenAgain
		: playing
			? strings.pause
			: resumeShown
				? strings.resume
				: strings.play;
	// Music mode without a close (a book episode): the slider would describe
	// the loop, not the story — a status line replaces it.
	const showMusicLine = !closed && musicPhase !== null;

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
			{/* Main row: the 56 px play circle (DESIGN.md — the page's one solid
			    round control), then a stack beside it: the seek row (slider +
			    clock) over the 12 px AI-narration disclosure, so the circle's
			    height is used and nothing hangs below it. */}
			<div className="flex items-center gap-3">
				<button
					type="button"
					onClick={onTogglePlay}
					ref={playButtonRef}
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
							<rect x="6" y="5" width="4" height="14" rx="1" />
							<rect x="14" y="5" width="4" height="14" rx="1" />
						</svg>
					) : (
						<svg
							aria-hidden="true"
							viewBox="0 0 24 24"
							className="ml-0.5 h-6 w-6"
							fill="currentColor"
						>
							<path d="M8 5v14l11-7z" />
						</svg>
					)}
				</button>
				<div className="min-w-0 flex-1">
					{/* The good-night close lives in a polite live region that is
					    always mounted, so its arrival is announced without moving
					    focus (player "Good-night close"). Empty, it takes no room. */}
					<p
						aria-live="polite"
						className="text-base text-neutral-700 empty:hidden"
						data-testid="player-goodnight"
					>
						{closed ? strings.goodNight : showMusicLine ? strings.bedtimeMusic : ""}
					</p>
					{!closed && !showMusicLine && (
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
								className="h-8 min-w-0 flex-1 accent-current"
							/>
							<span
								className="shrink-0 text-sm tabular-nums text-neutral-600"
								aria-hidden="true"
								data-testid="player-time"
							>
								{resumeShown
									? `${formatTime(resumeAtS ?? 0)} / ${formatTime(
											knownDuration > 0 ? knownDuration : Number.NaN,
										)}`
									: atRest
										? formatTime(knownDuration > 0 ? knownDuration : Number.NaN)
										: `${audioBusy ? "…" : formatTime(currentTime)} / ${formatTime(
												knownDuration > 0 ? knownDuration : Number.NaN,
											)}`}
							</span>
						</div>
					)}
					<p className="text-xs text-neutral-500">{strings.narrationNote}</p>
				</div>
			</div>
			{/* One quiet toolbar under a hairline: skip glyphs left, the sleep
			    timer and the music length right. On phones the two selects show
			    their glyph only (like the header's bedtime control); the label
			    text stays the accessible name, and from `sm` up it shows. */}
			<div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-neutral-200 pt-1">
				{!closed && !showMusicLine ? (
					<div className="-ml-2 flex items-center">
						<button
							type="button"
							onClick={() => onSkip(-SKIP_SECONDS)}
							data-testid="player-skip-back"
							className="inline-flex h-11 min-w-11 items-center justify-center gap-0.5 rounded px-1.5 text-neutral-700 transition-colors hover:bg-neutral-100"
						>
							<SkipGlyph direction="back" />
							<span aria-hidden="true" className="text-xs font-medium tabular-nums">
								{SKIP_SECONDS}
							</span>
							<span className="sr-only">{strings.skipBack}</span>
						</button>
						<button
							type="button"
							onClick={() => onSkip(SKIP_SECONDS)}
							data-testid="player-skip-forward"
							className="inline-flex h-11 min-w-11 items-center justify-center gap-0.5 rounded px-1.5 text-neutral-700 transition-colors hover:bg-neutral-100"
						>
							<span aria-hidden="true" className="text-xs font-medium tabular-nums">
								{SKIP_SECONDS}
							</span>
							<SkipGlyph direction="forward" />
							<span className="sr-only">{strings.skipForward}</span>
						</button>
					</div>
				) : musicPhase === "on" && !stoppingMusic ? (
					<button
						type="button"
						onClick={onStopMusic}
						data-testid="player-stop-music"
						className="inline-flex min-h-11 items-center rounded px-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100"
					>
						{strings.stopMusic}
					</button>
				) : (
					<span />
				)}
				<div className="flex items-center gap-1">
					<ChipSelect
						id="sleep-select"
						label={strings.sleep}
						glyph={<MoonGlyph />}
						value={sleepChoice}
						onChange={onSleepChange}
						options={[
							{ value: "off", label: strings.sleepOff },
							...SLEEP_MINUTES.map((minutes) => ({
								value: String(minutes),
								label: strings.sleepMinutes.replace("{minutes}", String(minutes)),
							})),
							{ value: "end", label: strings.sleepEndOfEpisode },
						]}
						extra={sleepRemainingS !== null ? formatTime(sleepRemainingS) : null}
					/>
					{/* Music after the story (device-local): hidden entirely when no
					    track is configured. */}
					{musicTrack !== null && (
						<ChipSelect
							id="music-select"
							label={strings.musicAfterStory}
							glyph={<NoteGlyph />}
							value={musicMinutes > 0 ? String(musicMinutes) : "off"}
							onChange={onMusicChoice}
							options={[
								{ value: "off", label: strings.musicOff },
								...MUSIC_MINUTES.map((minutes) => ({
									value: String(minutes),
									label: musicChoiceLabel(minutes, {
										minutes: strings.sleepMinutes,
										hours: strings.musicHours,
									}),
								})),
							]}
						/>
					)}
				</div>
			</div>
			{lockedHintShown && lockedNextHref && (
				<p role="status" className="mt-2 text-sm text-neutral-600">
					<Link href={lockedNextHref} className="inline-flex min-h-11 items-center hover:underline">
						{strings.lockedNextHint}
					</Link>
				</p>
			)}
			{audioFailed && (
				<p role="alert" className="mt-2 text-sm text-red-700">
					{strings.audioError}
				</p>
			)}
		</section>
	);
}
