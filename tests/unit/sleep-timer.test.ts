import { describe, expect, it } from "vitest";
import {
	FADE_MS,
	fadeVolume,
	isSleepExpired,
	rearmSleepDeadline,
	SLEEP_MINUTES,
	sleepDeadlineMs,
	sleepRemainingMs,
} from "../../src/lib/player/sleep-timer";

describe("sleepDeadlineMs (task 1.1)", () => {
	it("computes the epoch deadline for each fixed duration", () => {
		const now = 1_000_000;
		for (const minutes of SLEEP_MINUTES) {
			expect(sleepDeadlineMs({ kind: "minutes", minutes }, now)).toBe(now + minutes * 60_000);
		}
	});

	it("arms no deadline for off and end-of-episode", () => {
		expect(sleepDeadlineMs({ kind: "off" }, 0)).toBeNull();
		expect(sleepDeadlineMs({ kind: "endOfEpisode" }, 0)).toBeNull();
	});
});

describe("expiry and remaining math (task 1.1, spec 'Timer expires mid-episode')", () => {
	it("counts remaining time down to zero", () => {
		const deadline = 100_000;
		expect(sleepRemainingMs(deadline, 40_000)).toBe(60_000);
		expect(sleepRemainingMs(deadline, 99_999)).toBe(1);
		expect(sleepRemainingMs(deadline, 100_000)).toBe(0);
		// Never negative.
		expect(sleepRemainingMs(deadline, 200_000)).toBe(0);
	});

	it("expires exactly at the deadline", () => {
		expect(isSleepExpired(100_000, 99_999)).toBe(false);
		expect(isSleepExpired(100_000, 100_000)).toBe(true);
		expect(isSleepExpired(100_000, 100_001)).toBe(true);
	});
});

describe("rearmSleepDeadline (task 1.1, ADDED spec 'Timer survives the transition')", () => {
	it("keeps the remaining time of a future deadline", () => {
		// The transition to the next episode must not reset the timer: the
		// SAME expiry instant survives, i.e. the remaining time shrinks.
		const deadline = 1_000_000;
		expect(rearmSleepDeadline(deadline, 900_000)).toBe(deadline);
		expect(sleepRemainingMs(rearmSleepDeadline(deadline, 900_000) ?? 0, 950_000)).toBe(50_000);
	});

	it("collapses an expired deadline so fresh playback is not killed", () => {
		expect(rearmSleepDeadline(100_000, 100_000)).toBeNull();
		expect(rearmSleepDeadline(100_000, 200_000)).toBeNull();
		expect(rearmSleepDeadline(null, 0)).toBeNull();
	});
});

describe("fadeVolume (task 1.1, spec 'the audio SHALL fade out before stopping')", () => {
	it("is 1 outside the fade window and 0 at expiry", () => {
		expect(fadeVolume(FADE_MS + 1)).toBe(1);
		expect(fadeVolume(FADE_MS)).toBe(1);
		expect(fadeVolume(0)).toBe(0);
		expect(fadeVolume(-1000)).toBe(0);
	});

	it("stays within [0, 1] through the window", () => {
		for (let remaining = 0; remaining <= FADE_MS; remaining += 50) {
			const volume = fadeVolume(remaining);
			expect(volume).toBeGreaterThanOrEqual(0);
			expect(volume).toBeLessThanOrEqual(1);
		}
	});

	it("is monotonic: volume never rises as remaining time shrinks", () => {
		let previous = Number.POSITIVE_INFINITY;
		for (let remaining = FADE_MS; remaining >= 0; remaining -= 10) {
			const volume = fadeVolume(remaining);
			expect(volume).toBeLessThanOrEqual(previous);
			previous = volume;
		}
	});

	it("eases to rest at both ends (no click at stop)", () => {
		// Smoothstep: slope 0 at the window edges.
		expect(fadeVolume(FADE_MS - 1)).toBeGreaterThan(0.99);
		expect(fadeVolume(1)).toBeLessThan(0.01);
	});

	it("takes a shorter window for the close's 'Stop music' (add-audio-bookends)", () => {
		expect(fadeVolume(1500, 1500)).toBe(1);
		expect(fadeVolume(750, 1500)).toBeCloseTo(0.5, 5);
		expect(fadeVolume(0, 1500)).toBe(0);
		// The default window is unchanged.
		expect(fadeVolume(1500)).toBeLessThan(1);
	});
});
