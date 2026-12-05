"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { announcePlayback, onOtherPlayback } from "@/lib/player/one-sound";

/**
 * The home page's voice sample (add-voice-sample tasks 4.1/4.5, design
 * decision 3): ONE quiet line — a hairline 4px-radius chip ("Hear the
 * voices", a 44 px hit target), the excerpt's length and its tale beside
 * it, a 2 px progress bar under, and the site's one AI-narration statement.
 * Deliberately NOT the Player: no resume, no media session, no bedtime
 * mode, no sleep timer, no autoplay (design decision 3), and no
 * crossOrigin — there is no Web Audio graph here, so the plain element
 * needs no CORS approval. `preload="none"` keeps the content-catalog
 * promise that nothing of the sample loads before the press.
 *
 * Quieter than tonight's card on purpose (DESIGN.md: only the story may be
 * prominent, and roundness is reserved for the player's one solid circle):
 * the control is a small outlined chip — the header's bedtime-chip look —
 * and the text is small and gray. Tonight's card keeps the solid 56 px
 * circle, the warmth surface and the page's visual weight.
 *
 * Beacons: the element's play event sends `start` (once per page load — a
 * press whose audio never loads counts nothing) and a natural end sends
 * `complete`, fire-and-forget — a reporting failure never touches playback.
 * Pauses send nothing; a replay after a natural end re-sends nothing (start
 * once, complete once). Sample plays never touch /api/listen: they are
 * counted on their own path, outside every gate metric (listening-analytics).
 *
 * Strings arrive as a plain object prop (the catalog-browser pattern — no
 * client-side next-intl); the page composes them server-side, the AI note
 * being the player namespace's narrationNote (the site's ONE wording).
 */

/** The sample-play beacon endpoint (route: src/app/api/listen/sample). */
const SAMPLE_LISTEN_ENDPOINT = "/api/listen/sample";

/** Pre-formatted label strings the page passes down. */
export type VoiceSampleStrings = {
	/** The line's lead: "Hear the voices". */
	hear: string;
	/** ICU-free template "{seconds} seconds from “{title}”". */
	secondsFrom: string;
	/** The play control's accessible name — includes the tale (task 4.5). */
	playA11y: string;
	/** The control's accessible name while playing. */
	pauseA11y: string;
	/** Live-region announcements (playing / paused / natural end). */
	playingStatus: string;
	pausedStatus: string;
	endedStatus: string;
	/** The AI-narration statement, passed from the page. */
	aiNote: string;
};

export type VoiceSampleProps = {
	sampleId: string;
	url: string;
	title: string;
	durationS: number;
	strings: VoiceSampleStrings;
};

type PlayPhase = "idle" | "playing" | "paused" | "ended";

/** Fire-and-forget sample beacon — failures are swallowed. */
function sendSampleBeacon(sampleId: string, type: "start" | "complete"): void {
	try {
		navigator.sendBeacon(SAMPLE_LISTEN_ENDPOINT, JSON.stringify({ sampleId, type }));
	} catch {
		// queue-full or unsupported: reporting must never touch playback
	}
}

/** Play triangle / pause bars, 16 px, currentColor (the player's glyphs, smaller). */
function PlayGlyph() {
	return (
		<svg aria-hidden="true" viewBox="0 0 24 24" className="ml-0.5 h-4 w-4" fill="currentColor">
			<path d="M8 5v14l11-7z" />
		</svg>
	);
}

function PauseGlyph() {
	return (
		<svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
			<rect x="7" y="5" width="3.5" height="14" rx="1" />
			<rect x="13.5" y="5" width="3.5" height="14" rx="1" />
		</svg>
	);
}

export function VoiceSample({ sampleId, url, title, durationS, strings }: VoiceSampleProps) {
	const audioRef = useRef<HTMLAudioElement | null>(null);
	// Beacon once-flags: start on the FIRST play, complete on the FIRST
	// natural end — replays and resume-after-pause re-send nothing.
	const startSentRef = useRef(false);
	const completeSentRef = useRef(false);
	const [playing, setPlaying] = useState(false);
	const [phase, setPhase] = useState<PlayPhase>("idle");
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(0);

	// One sound at a time (task 4.2): tonight's player starting pauses this
	// sample. The sample announces itself from its own play handler, and the
	// player's mirror-image listener pauses tonight's story.
	useEffect(
		() =>
			onOtherPlayback("sample", () => {
				const audio = audioRef.current;
				if (audio && !audio.paused) {
					audio.pause();
				}
			}),
		[],
	);

	// Media element events (the Player's pattern, minimal): state for the
	// button's accessible name, the announcements and the progress bar.
	useEffect(() => {
		const audio = audioRef.current;
		if (!audio) {
			return;
		}
		const onPlay = () => {
			setPlaying(true);
			setPhase("playing");
			// The start beacon rides the element's play EVENT (the Player
			// tracker's semantics): a press whose audio never loads counts
			// nothing, a real start counts once.
			if (!startSentRef.current) {
				startSentRef.current = true;
				sendSampleBeacon(sampleId, "start");
			}
			announcePlayback("sample");
		};
		const onPause = () => {
			setPlaying(false);
			setPhase("paused");
		};
		const onTimeUpdate = () => {
			setCurrentTime(audio.currentTime);
			if (Number.isFinite(audio.duration) && audio.duration > 0) {
				setDuration(audio.duration);
			}
		};
		const onEnded = () => {
			setPlaying(false);
			setPhase("ended");
			if (startSentRef.current && !completeSentRef.current) {
				completeSentRef.current = true;
				sendSampleBeacon(sampleId, "complete");
			}
		};
		audio.addEventListener("play", onPlay);
		audio.addEventListener("pause", onPause);
		audio.addEventListener("timeupdate", onTimeUpdate);
		audio.addEventListener("ended", onEnded);
		return () => {
			audio.removeEventListener("play", onPlay);
			audio.removeEventListener("pause", onPause);
			audio.removeEventListener("timeupdate", onTimeUpdate);
			audio.removeEventListener("ended", onEnded);
		};
	}, [sampleId]);

	const onTogglePlay = useCallback(() => {
		const audio = audioRef.current;
		if (!audio) {
			return;
		}
		if (audio.paused) {
			void audio.play().catch(() => {
				// a refused play (blocked media, policy) stays quiet
			});
		} else {
			audio.pause();
		}
	}, []);

	// ICU-free templates, filled in here (the Player's sleepMinutes pattern).
	const secondsFrom = strings.secondsFrom
		.replace("{seconds}", String(durationS))
		.replace("{title}", title);
	const a11yName = playing
		? strings.pauseA11y
		: strings.playA11y.replace("{seconds}", String(durationS)).replace("{title}", title);
	const statusText =
		phase === "playing"
			? strings.playingStatus
			: phase === "paused"
				? strings.pausedStatus
				: phase === "ended"
					? strings.endedStatus
					: "";
	const knownDuration = duration > 0 ? duration : durationS;
	const playedPct =
		knownDuration > 0 ? Math.min(100, Math.max(0, (currentTime / knownDuration) * 100)) : 0;

	return (
		<div className="my-1" data-testid="voice-sample">
			<div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
				{/* A real button: keyboard operable, its accessible name carries
				    the tale and the length (task 4.5). A hairline 4px chip — NOT
				    a circle: DESIGN.md reserves roundness for the player's one
				    solid play circle; this stays chrome, a step below the story. */}
				<button
					type="button"
					onClick={onTogglePlay}
					aria-label={a11yName}
					data-testid="voice-sample-play"
					className="inline-flex h-8 items-center gap-1.5 rounded border border-neutral-400 px-2.5 text-sm font-medium text-neutral-900 transition-colors hover:bg-neutral-100 sm:h-11"
				>
					{playing ? <PauseGlyph /> : <PlayGlyph />}
					{playing ? strings.pauseA11y : strings.hear}
				</button>
				<p className="min-w-0 text-sm text-neutral-600">{secondsFrom}</p>
			</div>
			{/* Thin progress: not a control (a 30–45 s sample needs no seeking),
			    so it is a plain aria-hidden bar; reduced motion freezes it. */}
			<div aria-hidden="true" className="mt-1.5 h-0.5 w-full bg-neutral-200">
				<div
					className="h-full bg-neutral-500 transition-[width] duration-300 motion-reduce:transition-none"
					style={{ width: `${playedPct}%` }}
				/>
			</div>
			{/* The site's ONE AI-narration wording, quiet and small. */}
			<p className="mt-1 text-xs text-neutral-500">{strings.aiNote}</p>
			{/* State announcements without moving focus (the player's live
			    region pattern). Always mounted, empty at rest. */}
			<span className="sr-only" role="status" aria-live="polite">
				{statusText}
			</span>
			{/* biome-ignore lint/a11y/useMediaCaption: the sample is an excerpt of the same narration — transcripts/captions belong to the editorial-format change; the note above names the AI voices. */}
			<audio preload="none" src={url} ref={audioRef} className="hidden" />
		</div>
	);
}

/**
 * The page's render seam (content-catalog "No live sample"): a null sample —
 * no live row, or a live row whose public URL does not resolve (no
 * PUBLIC_AUDIO_BASE_URL) — renders NOTHING at all: no placeholder, no empty
 * box. Pinned at rest and in the null case by
 * tests/unit/voice-sample-control.test.ts.
 */
export function VoiceSampleControl({ sample }: { sample: VoiceSampleProps | null }) {
	if (sample === null) {
		return null;
	}
	return <VoiceSample {...sample} />;
}
