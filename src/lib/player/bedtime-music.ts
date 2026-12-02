/**
 * Bedtime music after the story (add-audio-bookends, owner decision
 * 2026-12-02) — pure logic, no browser or React imports, so the unit tests
 * pin it without a runtime. Player.tsx owns the element and the effects.
 *
 * Episode files are speech only. After a story ends and nothing else starts,
 * the player loops ONE shared track (already a seamless, loudness-normalized
 * loop) on the SAME `<audio>` element — iOS keeps a playing element alive on
 * a locked screen, but often refuses to start a second one from `ended` —
 * for the length the parent chose (device-local), then fades it out.
 *
 * The track comes from `src/lib/player/bedtime-music.json`
 * (`{ "track": null | { key, version, durationS } }`, written by the
 * pipeline's `music` command). `track: null` hides the feature entirely. The
 * client learns the track through GET /api/bedtime-music (src/app/api/
 * bedtime-music/route.ts), which resolves the key against the public audio
 * base — one tiny cached request, and the seam e2e uses to substitute a
 * fixture track or switch the feature off.
 */

import type { KeyValueStorage } from "./resume";

/** The committed track description (bedtime-music.json). */
export type BedtimeMusicConfig = {
	track: { key: string; version: number; durationS: number } | null;
};

/** What the player needs: an absolute (or same-origin) URL to loop. */
export type BedtimeMusicTrack = { url: string; version: number };

/** The parent's choices, in minutes; 0 is "Off". */
export const MUSIC_MINUTES = [5, 10, 20, 30, 45, 60, 90, 120] as const;

/**
 * The select label of a choice: minutes under an hour ("20 min"), whole and
 * half hours from 60 up ("1 h", "1½ h", "2 h"), from the localized templates.
 */
export function musicChoiceLabel(
	minutes: number,
	templates: { minutes: string; hours: string },
): string {
	if (minutes < 60) {
		return templates.minutes.replace("{minutes}", String(minutes));
	}
	const whole = Math.floor(minutes / 60);
	const hours = minutes % 60 === 30 ? `${whole}½` : String(minutes / 60);
	return templates.hours.replace("{hours}", hours);
}

/** The default when the parent has not chosen (owner decision). */
export const DEFAULT_MUSIC_MINUTES = 10;

/** localStorage key of the choice — device-only, like the bedtime preference. */
export const MUSIC_CHOICE_KEY = "fab:bedtimeMusic";

/** Endpoint answering `{ track: BedtimeMusicTrack | null }`. */
export const BEDTIME_MUSIC_ENDPOINT = "/api/bedtime-music";

/** The fade before the chosen time runs out (the sleep-timer curve). */
export const MUSIC_FADE_MS = 10_000;

/** The close's "Stop music" fade. */
export const STOP_MUSIC_FADE_MS = 1500;

/**
 * Resolve the committed config against the public audio base: null when no
 * track is configured, the base is unknown, or the key is not a plain
 * `music/…` object key (never a full URL or a path escape).
 */
export function resolveBedtimeMusic(
	config: BedtimeMusicConfig,
	publicBase: string | null,
): BedtimeMusicTrack | null {
	const track = config.track;
	if (track === null || !publicBase) {
		return null;
	}
	if (!/^music\/[A-Za-z0-9._-]+\.mp3$/.test(track.key) || track.key.includes("..")) {
		return null;
	}
	return { url: `${publicBase.replace(/\/+$/, "")}/${track.key}`, version: track.version };
}

/**
 * Parse the endpoint's answer on the client (no zod in the client bundle):
 * anything malformed is "no music".
 */
export function parseBedtimeMusicResponse(body: unknown): BedtimeMusicTrack | null {
	if (typeof body !== "object" || body === null) {
		return null;
	}
	const track = (body as { track?: unknown }).track;
	if (typeof track !== "object" || track === null) {
		return null;
	}
	const { url, version } = track as { url?: unknown; version?: unknown };
	if (typeof url !== "string" || url.length === 0 || typeof version !== "number") {
		return null;
	}
	return { url, version };
}

/** A stored value → minutes (0 = Off); unknown or absent → the default. */
export function parseMusicChoice(stored: string | null): number {
	if (stored === null) {
		return DEFAULT_MUSIC_MINUTES;
	}
	if (stored === "off") {
		return 0;
	}
	const minutes = Number(stored);
	return (MUSIC_MINUTES as readonly number[]).includes(minutes) ? minutes : DEFAULT_MUSIC_MINUTES;
}

/** The device's choice (storage blocked → the default). */
export function loadMusicChoice(storage: KeyValueStorage | null): number {
	if (storage === null) {
		return DEFAULT_MUSIC_MINUTES;
	}
	try {
		return parseMusicChoice(storage.getItem(MUSIC_CHOICE_KEY));
	} catch {
		return DEFAULT_MUSIC_MINUTES;
	}
}

/** Remember the choice on this device; a refusing storage keeps it in memory only. */
export function saveMusicChoice(storage: KeyValueStorage | null, minutes: number): void {
	if (storage === null) {
		return;
	}
	try {
		storage.setItem(MUSIC_CHOICE_KEY, minutes > 0 ? String(minutes) : "off");
	} catch {
		// storage blocked: the choice lasts for this page only
	}
}

/**
 * Whether the music starts when a story's file ends: only when a track is
 * configured, the parent has not chosen Off, and playback does NOT continue
 * with the next episode (autoplay → no music). A stop — "stop after this
 * episode", a locked next episode, the last episode, a tale — starts it.
 */
export function shouldStartMusic(opts: {
	track: BedtimeMusicTrack | null;
	minutes: number;
	endAction: "navigate" | "stop";
}): boolean {
	return opts.track !== null && opts.minutes > 0 && opts.endAction === "stop";
}

/**
 * The music's time budget, counted in PLAYED wall-clock time: a pause (the
 * lock screen) suspends it, a resume continues until the chosen end.
 * Wall clock rather than `currentTime` because the track loops.
 */
export function createMusicBudget(minutes: number) {
	let totalMs = minutes * 60_000;
	let playedMs = 0; // played time before the current run
	let playingSince: number | null = null;
	const played = (nowMs: number) =>
		playedMs + (playingSince === null ? 0 : Math.max(0, nowMs - playingSince));
	return {
		onPlay(nowMs: number): void {
			if (playingSince === null) {
				playingSince = nowMs;
			}
		},
		onPause(nowMs: number): void {
			if (playingSince !== null) {
				playedMs = played(nowMs);
				playingSince = null;
			}
		},
		remainingMs(nowMs: number): number {
			return Math.max(0, totalMs - played(nowMs));
		},
		/**
		 * The parent changed the length while the music runs: the new choice
		 * counts from the music's start (time already played is kept). A
		 * choice shorter than what has played — or Off (0) — does not cut
		 * the sound: it leaves `minRemainingMs` (the fade window) to run.
		 */
		setMinutes(next: number, nowMs: number, minRemainingMs: number): void {
			totalMs = Math.max(next * 60_000, played(nowMs) + minRemainingMs);
		},
	};
}

export type MusicBudget = ReturnType<typeof createMusicBudget>;
