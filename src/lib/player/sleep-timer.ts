/**
 * Sleep-timer math for the bedtime player (add-audio-player task 1.1) —
 * deliberately a pure module with no browser or React imports, so the unit
 * tests pin the expiry, re-arm and fade behaviour without a runtime.
 *
 * The player component holds the state; this module owns the rules:
 * - the fixed duration list of the baseline player spec (10/15/20/30 min)
 *   plus the "end of this episode" option (which the autoplay decision
 *   reads, src/lib/player/autoplay.ts);
 * - deadline computation and re-arm from a stored deadline (sessionStorage,
 *   design decision 3 — the timer keeps its remaining time across an
 *   automatic transition to the next episode, the ADDED "Sleep timer
 *   continuity" requirement);
 * - the fade curve the player applies in the last FADE_MS of the window
 *   (1 → 0, monotonic; applied through a Web Audio gain on iOS, where
 *   `audio.volume` writes are ignored — design decision 2).
 */

/** The fixed durations the sleep-timer menu offers, in minutes. */
export const SLEEP_MINUTES = [10, 15, 20, 30] as const;

/** sessionStorage key of the armed deadline (epoch ms) — design decision 3. */
export const SLEEP_DEADLINE_KEY = "fab:sleepDeadline";

/**
 * sessionStorage companion of the deadline: the menu value that armed it
 * ("10"…"30"), kept so a re-armed player (the autoplay transition) can show
 * the running choice in its menu. Purely display — the deadline key alone
 * drives the behaviour.
 */
export const SLEEP_CHOICE_KEY = "fab:sleepChoice";

/** Length of the fade-out before the timer stops playback. */
export const FADE_MS = 5000;

/** The sleep-timer menu's choices. Minutes map 1:1 onto {@link SLEEP_MINUTES}. */
export type SleepChoice =
	| { kind: "off" }
	| { kind: "minutes"; minutes: number }
	| {
			kind: "endOfEpisode";
	  };

/**
 * The epoch-ms deadline a choice implies, or null when the choice sets no
 * deadline ("off" arms nothing; "end of this episode" is deadline-free —
 * the autoplay decision stops at the natural end instead).
 */
export function sleepDeadlineMs(choice: SleepChoice, nowMs: number): number | null {
	if (choice.kind === "minutes") {
		return nowMs + choice.minutes * 60_000;
	}
	return null;
}

/** Milliseconds left until the deadline, never negative. */
export function sleepRemainingMs(deadlineMs: number, nowMs: number): number {
	return Math.max(0, deadlineMs - nowMs);
}

/** Whether the deadline has passed (or is exactly now). */
export function isSleepExpired(deadlineMs: number, nowMs: number): boolean {
	return deadlineMs <= nowMs;
}

/**
 * Re-arm from a stored deadline: a future deadline keeps its REMAINING time
 * (the continuity requirement — the timer survives the automatic transition
 * with the same expiry instant), an expired or absent one collapses to null
 * so the player starts clean instead of instantly killing fresh playback.
 */
export function rearmSleepDeadline(storedMs: number | null, nowMs: number): number | null {
	if (storedMs === null || isSleepExpired(storedMs, nowMs)) {
		return null;
	}
	return storedMs;
}

/**
 * The volume during the fade window, from the time REMAINING until the
 * deadline: 1 outside the window, easing down to 0 as remaining hits 0
 * (smoothstep on the elapsed fraction — monotonic, ends at rest, so the
 * stop never clicks). `windowMs` defaults to the sleep timer's
 * {@link FADE_MS}; the good-night close's "Stop music" reuses the curve
 * with its shorter window (add-audio-bookends decision 8).
 */
export function fadeVolume(remainingMs: number, windowMs: number = FADE_MS): number {
	if (remainingMs <= 0) {
		return 0;
	}
	if (remainingMs >= windowMs) {
		return 1;
	}
	const progress = 1 - remainingMs / windowMs; // 0 → 1 through the window
	return 1 - progress * progress * (3 - 2 * progress);
}
