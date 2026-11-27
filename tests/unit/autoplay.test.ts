import { describe, expect, it } from "vitest";
import { coverPath, coverUrl } from "../../src/lib/player/artwork";
import {
	AUTOPLAY_FLAG_KEY,
	consumeAutoplayFlag,
	decideEndOfEpisode,
	isStopAfterSet,
	requestAutoplay,
	STOP_AFTER_KEY,
	setStopAfter,
} from "../../src/lib/player/autoplay";
import type { KeyValueStorage } from "../../src/lib/player/resume";

function fakeStorage(): KeyValueStorage {
	const map = new Map<string, string>();
	return {
		getItem: (key) => map.get(key) ?? null,
		setItem: (key, value) => {
			map.set(key, value);
		},
		removeItem: (key) => {
			map.delete(key);
		},
	};
}

describe("decideEndOfEpisode (task 1.3, baseline autoplay scenarios)", () => {
	it("navigates to a playable next episode", () => {
		expect(decideEndOfEpisode({ stopAfter: false, nextHref: "/en/stories/b/2" })).toEqual({
			action: "navigate",
			href: "/en/stories/b/2",
		});
	});

	it("stops when the listener chose stop-after ('end of this episode')", () => {
		expect(decideEndOfEpisode({ stopAfter: true, nextHref: "/en/stories/b/2" })).toEqual({
			action: "stop",
		});
	});

	it("stops quietly when the next episode is locked or absent", () => {
		// The page passes nextHref only for a FREE next chapter with ready
		// audio: null covers both "locked" and "no next episode".
		expect(decideEndOfEpisode({ stopAfter: false, nextHref: null })).toEqual({
			action: "stop",
		});
	});
});

describe("the stop-after choice (task 1.3)", () => {
	it("sets, reads and clears the flag", () => {
		const storage = fakeStorage();
		expect(isStopAfterSet(storage)).toBe(false);
		setStopAfter(storage, true);
		expect(storage.getItem(STOP_AFTER_KEY)).toBe("1");
		expect(isStopAfterSet(storage)).toBe(true);
		setStopAfter(storage, false);
		expect(storage.getItem(STOP_AFTER_KEY)).toBeNull();
		expect(isStopAfterSet(storage)).toBe(false);
	});
});

describe("the autoplay handshake (task 1.3, design decision 1)", () => {
	it("consumes the flag exactly once — cleared on read", () => {
		const storage = fakeStorage();
		expect(consumeAutoplayFlag(storage)).toBe(false);
		requestAutoplay(storage);
		expect(storage.getItem(AUTOPLAY_FLAG_KEY)).toBe("1");
		expect(consumeAutoplayFlag(storage)).toBe(true);
		// A second mount (bfcache restore) must never replay it.
		expect(consumeAutoplayFlag(storage)).toBe(false);
	});
});

describe("coverPath (task 1.3, design decision 6)", () => {
	it("follows the documented covers/ convention", () => {
		expect(coverPath("en", "seed-the-three-little-pigs")).toBe(
			"covers/en/seed-the-three-little-pigs-512.webp",
		);
	});
});

describe("coverUrl (task 1.3)", () => {
	it("builds the absolute URL over the public audio base", () => {
		expect(coverUrl("https://cdn.example.com", "en", "the-pigs")).toBe(
			"https://cdn.example.com/covers/en/the-pigs-512.webp",
		);
	});

	it("tolerates a trailing slash on the base", () => {
		expect(coverUrl("https://cdn.example.com/", "en", "the-pigs")).toBe(
			"https://cdn.example.com/covers/en/the-pigs-512.webp",
		);
	});

	it("is null when the base is unconfigured (no junk URLs)", () => {
		expect(coverUrl(null, "en", "the-pigs")).toBeNull();
		expect(coverUrl(undefined, "en", "the-pigs")).toBeNull();
		expect(coverUrl("", "en", "the-pigs")).toBeNull();
		expect(coverUrl("   ", "en", "the-pigs")).toBeNull();
	});

	it("is null for segment shapes outside the convention (never a junk URL)", () => {
		expect(coverUrl("https://cdn.example.com", "EN", "the-pigs")).toBeNull();
		expect(coverUrl("https://cdn.example.com", "en", "The Pigs")).toBeNull();
		expect(coverUrl("https://cdn.example.com", "en", "../escape")).toBeNull();
	});
});
