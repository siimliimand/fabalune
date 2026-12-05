import { describe, expect, it } from "vitest";
import {
	publicAudioUrl,
	r2KeySchema,
	voiceSampleKeySchema,
	voiceSampleR2Key,
} from "../../src/lib/audio/r2-key";

/** `parse` succeeds silently; `expectKey(key).pass` reads well in loops. */
function key(key: string) {
	return r2KeySchema.safeParse(key);
}

describe("r2KeySchema — valid keys", () => {
	it("accepts the seed keys (the production fixtures)", () => {
		for (const valid of [
			"en/seed-the-three-little-pigs/ch1-v1.mp3",
			"en/seed-the-wonderful-wizard-of-oz/ch1-v1.mp3",
			"en/seed-the-wonderful-wizard-of-oz/ch2-v1.mp3",
			"en/seed-the-wonderful-wizard-of-oz/ch3-v1.mp3",
		]) {
			expect(key(valid).success, valid).toBe(true);
		}
	});

	it("accepts single-word segments and wav files", () => {
		for (const valid of [
			"de/rot/grimm.wav",
			"en/tale/chapter1.mp3",
			"fil/b1/ch.mp3",
			"en/oz-book-1/ch10-v2.wav",
		]) {
			expect(key(valid).success, valid).toBe(true);
		}
	});

	it("preserves the key on success", () => {
		const parsed = r2KeySchema.parse("en/story/ch1.mp3");
		expect(parsed).toBe("en/story/ch1.mp3");
	});
});

describe("r2KeySchema — traversal and slashes", () => {
	it("rejects '..' traversal segments", () => {
		for (const bad of [
			"../seed-audio/ch1.mp3",
			"en/../seed-audio/ch1.mp3",
			"en/seed-audio/../other/ch1.mp3",
			"en/seed-audio/ch1/../../ch1.mp3",
		]) {
			expect(key(bad).success, bad).toBe(false);
		}
	});

	it("rejects double slashes (empty segments)", () => {
		for (const bad of ["en//ch1.mp3", "en//story/ch1.mp3", "en/story//ch1.mp3"]) {
			expect(key(bad).success, bad).toBe(false);
		}
	});

	it("rejects leading and trailing slashes", () => {
		for (const bad of ["/en/story/ch1.mp3", "en/story/ch1.mp3/", "/en/story/ch1.mp3/"]) {
			expect(key(bad).success, bad).toBe(false);
		}
	});

	it("rejects the empty key", () => {
		expect(key("").success).toBe(false);
	});
});

describe("r2KeySchema — language prefix", () => {
	it("rejects an uppercase language prefix", () => {
		for (const bad of ["EN/story/ch1.mp3", "En/story/ch1.mp3", "en-GB/story/ch1.mp3"]) {
			expect(key(bad).success, bad).toBe(false);
		}
	});

	it("rejects a first segment that is no language code", () => {
		for (const bad of ["123/story/ch1.mp3", "e/story/ch1.mp3", "en1/story/ch1.mp3"]) {
			expect(key(bad).success, bad).toBe(false);
		}
	});
});

describe("r2KeySchema — extensions", () => {
	it("rejects wrong or missing extensions", () => {
		for (const bad of [
			"en/story/ch1.txt",
			"en/story/ch1",
			"en/story/ch1.mp4",
			"en/story/ch1.mp3.bak",
			"en/story/ch1.MP3",
			"en/story/.mp3",
		]) {
			expect(key(bad).success, bad).toBe(false);
		}
	});
});

describe("r2KeySchema — segments", () => {
	it("rejects the wrong number of segments", () => {
		for (const bad of ["ch1.mp3", "en/ch1.mp3", "en/story/extra/ch1.mp3"]) {
			expect(key(bad).success, bad).toBe(false);
		}
	});

	it("rejects non-slug characters in segments", () => {
		for (const bad of [
			"en/story_name/ch1.mp3",
			"en/story/ch1_name.mp3",
			"en/-story/ch1.mp3",
			"en/story-/ch1.mp3",
			"en/Story/ch1.mp3",
			"en/ström/ch1.mp3",
		]) {
			expect(key(bad).success, bad).toBe(false);
		}
	});
});

describe("voice sample keys and URLs (add-voice-sample design decisions 1–2)", () => {
	it("voiceSampleR2Key builds samples/<lang>/<id>.mp3", () => {
		expect(voiceSampleR2Key("en", "01ARZ3NDEKTSV4RRFFQ69G5FAV")).toBe(
			"samples/en/01ARZ3NDEKTSV4RRFFQ69G5FAV.mp3",
		);
	});

	it("voiceSampleKeySchema accepts the built shape (a real ULID id)", () => {
		expect(
			voiceSampleKeySchema.safeParse("samples/en/01ARZ3NDEKTSV4RRFFQ69G5FAV.mp3").success,
		).toBe(true);
	});

	it("voiceSampleKeySchema rejects foreign shapes", () => {
		for (const bad of [
			"episodes/en/01ARZ3NDEKTSV4RRFFQ69G5FAV.mp3", // wrong prefix — a sample never rides the episodes tree
			"samples/en/01ABCDEF.mp3", // not a 26-char ULID
			"samples/en/x.mp3", // not a ULID at all
			"samples/en/01ARZ3NDEKTSV4RRFFQ69G5FAV.wav", // samples are MP3
			"samples/en/01ARZ3NDEKTSV4RRFFQ69G5FAV.mp3/extra", // wrong segment count
			"samples/EN/01ARZ3NDEKTSV4RRFFQ69G5FAV.mp3", // uppercase lang
			"samples/en/../secret.mp3", // traversal
		]) {
			expect(voiceSampleKeySchema.safeParse(bad).success, bad).toBe(false);
		}
	});

	it("publicAudioUrl composes the absolute URL and trims the base", () => {
		expect(publicAudioUrl("https://media.fabaluna.com", "samples/en/x.mp3")).toBe(
			"https://media.fabaluna.com/samples/en/x.mp3",
		);
		expect(publicAudioUrl("https://media.fabaluna.com/", "samples/en/x.mp3")).toBe(
			"https://media.fabaluna.com/samples/en/x.mp3",
		);
		expect(publicAudioUrl("  https://media.fabaluna.com ", "samples/en/x.mp3")).toBe(
			"https://media.fabaluna.com/samples/en/x.mp3",
		);
	});

	it("publicAudioUrl returns null without a base (pages never emit a junk URL)", () => {
		expect(publicAudioUrl(null, "samples/en/x.mp3")).toBeNull();
		expect(publicAudioUrl(undefined, "samples/en/x.mp3")).toBeNull();
		expect(publicAudioUrl("", "samples/en/x.mp3")).toBeNull();
		expect(publicAudioUrl("   ", "samples/en/x.mp3")).toBeNull();
	});
});
