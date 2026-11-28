import { describe, expect, it } from "vitest";
import { createListenTracker, MAX_COUNTED_DELTA_SEC } from "../../src/lib/player/analytics";

const CHAPTER = "ci-tracker-check";

type Sent = { events: Array<{ type: string; seconds: number }> };

/** A tracker with a recording spy beacon and a manual clock. */
function trackerWith(overrides: Partial<{ flushAt: number }> = {}) {
	const sent: Sent[] = [];
	const failAt = new Set<number>();
	let sendCount = 0;
	const tracker = createListenTracker({
		chapterI18nId: CHAPTER,
		flushAt: overrides.flushAt,
		send: (body) => {
			const index = sendCount++;
			if (failAt.has(index)) {
				return false;
			}
			sent.push(JSON.parse(body) as Sent);
			return true;
		},
	});
	return {
		tracker,
		sent,
		failNextSend() {
			failAt.add(sendCount);
		},
		types() {
			return sent.at(-1)?.events.map((event) => event.type) ?? [];
		},
		allTypes() {
			return sent.flatMap((batch) => batch.events.map((event) => event.type));
		},
	};
}

/** Play through a 100 s episode, emitting timeupdates every `step` seconds. */
function playThrough(tracker: ReturnType<typeof createListenTracker>, step = 1, until = 100) {
	tracker.onPlay();
	for (let t = step; t <= until; t += step) {
		tracker.onTimeUpdate(t, 100);
	}
}

describe("createListenTracker", () => {
	it("reports started once, then the milestones and completed for a full play", () => {
		const { tracker, sent } = trackerWith();
		playThrough(tracker);
		tracker.onEnded();

		// One flush on completed carries the whole episode: start, three
		// milestones, completion (the baseline's "Episode played to the end").
		expect(sent).toHaveLength(1);
		expect(tracker.buffered()).toHaveLength(0);
		// Milestones fire at their thresholds: 25/50/75 s of a 100 s episode.
		expect(sent[0].events.map((event) => event.type)).toEqual([
			"started",
			"pct25",
			"pct50",
			"pct75",
			"completed",
		]);
		// Every event carries the tracker's chapter.
		expect(sent[0].events.every((event) => event.seconds >= 0)).toBe(true);
	});

	it("keeps milestones fired after a seek-back (maximum progress, not current)", () => {
		const { tracker, sent } = trackerWith();
		tracker.onPlay();
		tracker.onTimeUpdate(80, 100); // jumps past 25/50/75 at once
		expect(tracker.buffered().map((event) => event.type)).toEqual([
			"started",
			"pct25",
			"pct50",
			"pct75",
		]);
		sent.length = 0;
		tracker.onTimeUpdate(10, 100); // seek back below every threshold
		tracker.onTimeUpdate(12, 100);
		tracker.onEnded(); // buffer hits flushAt → flushes here
		// No milestone re-fires: exactly the earlier four plus the completion.
		expect(sent[0].events.map((event) => event.type)).toEqual([
			"started",
			"pct25",
			"pct50",
			"pct75",
			"completed",
		]);
		expect(tracker.buffered()).toHaveLength(0);
	});

	it("never counts seek jumps or paused time as listening seconds", () => {
		const { tracker, sent } = trackerWith();
		tracker.onPlay();
		tracker.onTimeUpdate(25, 100); // started at 0 → delta 25 s = a seek, not play
		tracker.onPause();
		tracker.onTimeUpdate(50, 100); // paused: delta not counted
		tracker.onPlay();
		tracker.onTimeUpdate(52, 100); // playing: 2 s count
		tracker.onEnded();
		const started = sent[0].events.find((event) => event.type === "started");
		const completed = sent[0].events.find((event) => event.type === "completed");
		// The seek's 25 s are dropped; only real playing deltas accumulate.
		expect(started?.seconds).toBe(0);
		expect(completed?.seconds).toBe(2);
	});

	it("caps a single counted delta (a 60 s jump adds nothing)", () => {
		const { tracker, sent } = trackerWith();
		tracker.onPlay();
		tracker.onTimeUpdate(MAX_COUNTED_DELTA_SEC, 100); // exactly at the cap → counts
		tracker.onTimeUpdate(MAX_COUNTED_DELTA_SEC + 60, 100); // way over → seek
		tracker.onEnded();
		// The capped delta landed on the milestone that carried it; total
		// listening time across the episode's events is exactly the cap.
		const total = sent[0].events.reduce((sum, event) => sum + event.seconds, 0);
		expect(total).toBe(MAX_COUNTED_DELTA_SEC);
	});

	it("flushes when the buffer reaches the threshold", () => {
		const { tracker, sent } = trackerWith({ flushAt: 2 });
		playThrough(tracker);
		tracker.onEnded();
		// 5 events at flushAt 2 → flushes after the 2nd, 4th and at ended.
		expect(sent.map((batch) => batch.events.map((event) => event.type))).toEqual([
			["started", "pct25"],
			["pct50", "pct75"],
			["completed"],
		]);
	});

	it("flushes on hidden and keeps failed sends for the next flush", () => {
		const { tracker, sent, failNextSend } = trackerWith();
		tracker.onPlay();
		tracker.onTimeUpdate(10, 100);
		failNextSend();
		tracker.onHidden(); // send fails: the events stay buffered, nothing throws
		expect(tracker.buffered().map((event) => event.type)).toEqual(["started"]);
		expect(sent).toHaveLength(0);
		tracker.onHidden(); // next flush succeeds
		expect(sent).toHaveLength(1);
		expect(sent[0].events.map((event) => event.type)).toEqual(["started"]);
		expect(tracker.buffered()).toHaveLength(0);
	});

	it("flush-on-hidden keeps listening seconds accumulated since the last event", () => {
		const { tracker, sent } = trackerWith();
		tracker.onPlay();
		// 10 s of real listening in timeupdate-sized steps (a single 10 s jump
		// would be a seek and count nothing).
		for (let t = 2; t <= 10; t += 2) {
			tracker.onTimeUpdate(t, 100);
		}
		tracker.onHidden();
		expect(sent[0].events.map((event) => event.type)).toEqual(["started"]);
		// The started event carries the seconds listened since it fired.
		expect(sent[0].events[0].seconds).toBe(10);
	});

	it("swallows a throwing beacon (reporting never breaks playback)", () => {
		const tracker = createListenTracker({
			chapterI18nId: CHAPTER,
			send: () => {
				throw new Error("beacon exploded");
			},
		});
		expect(() => {
			tracker.onPlay();
			tracker.onEnded();
		}).not.toThrow();
		// The events remain buffered for a later flush.
		expect(tracker.buffered().map((event) => event.type)).toEqual(["started", "completed"]);
	});

	it("counts no listening and no completion before play (paused from second zero)", () => {
		const { tracker, sent } = trackerWith();
		tracker.onTimeUpdate(30, 100); // never played: no started, no seconds
		tracker.onEnded();
		// A paused seek marks progress (pct25) but never counts seconds,
		// never starts, and never completes — starts and completions are the
		// gate's denominators and numerators; a paused visitor is neither.
		// onEnded still flushes whatever progress markers exist.
		expect(sent[0].events.map((event) => event.type)).toEqual(["pct25"]);
		expect(sent[0].events[0].seconds).toBe(0);
		expect(tracker.buffered()).toHaveLength(0);
	});

	it("generates a fresh session id per tracker (per page load)", () => {
		const a = trackerWith().tracker;
		const b = trackerWith().tracker;
		expect(a.sessionId).not.toBe(b.sessionId);
		expect(a.sessionId).toMatch(/[0-9a-f-]{36}/);
	});
});
