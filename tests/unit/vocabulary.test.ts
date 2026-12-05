import { describe, expect, it } from "vitest";
import {
	AUDIO_STATUSES,
	isAudioStatus,
	isSamplePlayType,
	isStoryI18nStatus,
	isStoryType,
	isVoiceSampleStatus,
	SAMPLE_PLAY_TYPES,
	STORY_I18N_STATUSES,
	STORY_TYPES,
	VOICE_SAMPLE_STATUSES,
} from "../../src/db/schema/vocabulary";

describe("content vocabularies (design decision 2)", () => {
	it("declares the canonical vocabularies", () => {
		expect(STORY_TYPES).toEqual(["tale", "book"]);
		expect(STORY_I18N_STATUSES).toEqual(["draft", "beta", "published"]);
		expect(AUDIO_STATUSES).toEqual(["pending", "generating", "qa", "ready", "error"]);
		expect(VOICE_SAMPLE_STATUSES).toEqual(["draft", "live", "retired"]);
		expect(SAMPLE_PLAY_TYPES).toEqual(["start", "complete"]);
	});

	it("accepts every declared member", () => {
		for (const value of STORY_TYPES) expect(isStoryType(value)).toBe(true);
		for (const value of STORY_I18N_STATUSES) expect(isStoryI18nStatus(value)).toBe(true);
		for (const value of AUDIO_STATUSES) expect(isAudioStatus(value)).toBe(true);
		for (const value of VOICE_SAMPLE_STATUSES) expect(isVoiceSampleStatus(value)).toBe(true);
		for (const value of SAMPLE_PLAY_TYPES) expect(isSamplePlayType(value)).toBe(true);
	});

	it("rejects non-members", () => {
		for (const notAStatus of ["", "published ", "review", "processing", "ready?", "PUBLISHED"]) {
			expect(isStoryType(notAStatus)).toBe(false);
			expect(isStoryI18nStatus(notAStatus)).toBe(false);
			expect(isAudioStatus(notAStatus)).toBe(false);
		}
		for (const notASampleStatus of ["", "live ", "approved", "LIVE", "playing"]) {
			expect(isVoiceSampleStatus(notASampleStatus)).toBe(false);
			expect(isSamplePlayType(notASampleStatus)).toBe(false);
		}
	});
});
