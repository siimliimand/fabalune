import { describe, expect, it } from "vitest";
import {
	createMusicBudget,
	DEFAULT_MUSIC_MINUTES,
	loadMusicChoice,
	MUSIC_CHOICE_KEY,
	MUSIC_MINUTES,
	musicChoiceLabel,
	parseBedtimeMusicResponse,
	parseMusicChoice,
	resolveBedtimeMusic,
	saveMusicChoice,
	shouldStartMusic,
} from "../../src/lib/player/bedtime-music";
import committed from "../../src/lib/player/bedtime-music.json";
import type { KeyValueStorage } from "../../src/lib/player/resume";

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
	const data = new Map<string, string>();
	return {
		data,
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => {
			data.set(key, value);
		},
		removeItem: (key) => {
			data.delete(key);
		},
	};
}

const TRACK = { url: "https://audio.example/music/bedtime-v1.mp3", version: 1 };

describe("the music choice (device-local)", () => {
	it("defaults to 10 minutes", () => {
		expect(DEFAULT_MUSIC_MINUTES).toBe(10);
		expect(loadMusicChoice(memoryStorage())).toBe(10);
		expect(loadMusicChoice(null)).toBe(10);
	});

	it("round-trips every choice, Off included", () => {
		const storage = memoryStorage();
		for (const minutes of [0, 5, 10, 20, 30, 45, 60, 90, 120]) {
			saveMusicChoice(storage, minutes);
			expect(loadMusicChoice(storage)).toBe(minutes);
		}
		saveMusicChoice(storage, 0);
		expect(storage.data.get(MUSIC_CHOICE_KEY)).toBe("off");
	});

	it("treats unknown stored values as the default", () => {
		expect(parseMusicChoice("7")).toBe(10);
		expect(parseMusicChoice("abc")).toBe(10);
		expect(parseMusicChoice("off")).toBe(0);
	});

	it("survives a throwing storage", () => {
		const throwing: KeyValueStorage = {
			getItem: () => {
				throw new Error("blocked");
			},
			setItem: () => {
				throw new Error("blocked");
			},
			removeItem: () => {},
		};
		expect(loadMusicChoice(throwing)).toBe(10);
		expect(() => saveMusicChoice(throwing, 5)).not.toThrow();
	});
});

describe("shouldStartMusic", () => {
	it("starts after a story that stops (tale, stop-after, locked or last episode)", () => {
		expect(shouldStartMusic({ track: TRACK, minutes: 10, endAction: "stop" })).toBe(true);
	});

	it("never when the next episode starts", () => {
		expect(shouldStartMusic({ track: TRACK, minutes: 10, endAction: "navigate" })).toBe(false);
	});

	it("never when the parent chose Off or no track is configured", () => {
		expect(shouldStartMusic({ track: TRACK, minutes: 0, endAction: "stop" })).toBe(false);
		expect(shouldStartMusic({ track: null, minutes: 10, endAction: "stop" })).toBe(false);
	});
});

describe("createMusicBudget — played wall-clock time", () => {
	it("a longer choice while playing extends the running music", () => {
		const budget = createMusicBudget(30);
		budget.onPlay(0);
		budget.setMinutes(120, 25 * 60_000, 10_000);
		expect(budget.remainingMs(25 * 60_000)).toBe(95 * 60_000);
		expect(budget.remainingMs(30 * 60_000)).toBe(90 * 60_000); // past the old 30 min
	});

	it("a shorter choice (or Off) than already played leaves only the fade", () => {
		const budget = createMusicBudget(30);
		budget.onPlay(0);
		budget.setMinutes(10, 20 * 60_000, 10_000);
		expect(budget.remainingMs(20 * 60_000)).toBe(10_000);
		budget.setMinutes(0, 20 * 60_000, 10_000);
		expect(budget.remainingMs(20 * 60_000)).toBe(10_000);
	});

	it("a change while paused keeps the played time", () => {
		const budget = createMusicBudget(10);
		budget.onPlay(0);
		budget.onPause(60_000);
		budget.setMinutes(20, 500_000, 10_000);
		expect(budget.remainingMs(900_000)).toBe(19 * 60_000);
	});

	it("runs down only while playing; a pause suspends it", () => {
		const budget = createMusicBudget(5);
		expect(budget.remainingMs(0)).toBe(300_000);
		budget.onPlay(0);
		expect(budget.remainingMs(60_000)).toBe(240_000);
		budget.onPause(60_000);
		expect(budget.remainingMs(600_000)).toBe(240_000); // paused 9 min: unchanged
		budget.onPlay(600_000);
		expect(budget.remainingMs(840_000)).toBe(0);
		expect(budget.remainingMs(900_000)).toBe(0);
	});

	it("ignores repeated play/pause notifications", () => {
		const budget = createMusicBudget(10);
		budget.onPlay(0);
		budget.onPlay(30_000); // a second play event does not restart the clock
		budget.onPause(60_000);
		budget.onPause(90_000);
		expect(budget.remainingMs(120_000)).toBe(540_000);
	});
});

describe("the track description", () => {
	it("is committed with the agreed shape", () => {
		expect(Object.keys(committed)).toEqual(["track"]);
	});

	it("resolves a key against the public audio base", () => {
		expect(
			resolveBedtimeMusic(
				{ track: { key: "music/bedtime-v2.mp3", version: 2, durationS: 180 } },
				"https://audio.example/",
			),
		).toEqual({ url: "https://audio.example/music/bedtime-v2.mp3", version: 2 });
	});

	it("is null without a track, a base, or with a key outside music/", () => {
		const track = { key: "music/bedtime-v1.mp3", version: 1, durationS: 180 };
		expect(resolveBedtimeMusic({ track: null }, "https://audio.example")).toBeNull();
		expect(resolveBedtimeMusic({ track }, null)).toBeNull();
		expect(
			resolveBedtimeMusic({ track: { ...track, key: "en/x/ch1.mp3" } }, "https://a.example"),
		).toBeNull();
		expect(
			resolveBedtimeMusic({ track: { ...track, key: "music/../secret.mp3" } }, "https://a.example"),
		).toBeNull();
	});

	it("parses the endpoint's answer defensively", () => {
		expect(parseBedtimeMusicResponse({ track: TRACK })).toEqual(TRACK);
		expect(parseBedtimeMusicResponse({ track: null })).toBeNull();
		expect(parseBedtimeMusicResponse({ track: { url: "", version: 1 } })).toBeNull();
		expect(parseBedtimeMusicResponse({ track: { url: "x" } })).toBeNull();
		expect(parseBedtimeMusicResponse(null)).toBeNull();
		expect(parseBedtimeMusicResponse("nope")).toBeNull();
	});
});

describe("musicChoiceLabel", () => {
	const en = { minutes: "{minutes} min", hours: "{hours} h" };
	const de = { minutes: "{minutes} Min.", hours: "{hours} Std." };
	it("minutes under an hour, whole and half hours from 60 up", () => {
		expect(MUSIC_MINUTES.map((m) => musicChoiceLabel(m, en))).toEqual([
			"5 min",
			"10 min",
			"20 min",
			"30 min",
			"45 min",
			"1 h",
			"1½ h",
			"2 h",
		]);
		expect(musicChoiceLabel(90, de)).toBe("1½ Std.");
		expect(musicChoiceLabel(120, de)).toBe("2 Std.");
	});
});
