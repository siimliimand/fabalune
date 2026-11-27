import { describe, expect, it } from "vitest";
import {
	AUDIO_STATUSES,
	isAudioStatus,
	isStoryI18nStatus,
	isStoryType,
	STORY_I18N_STATUSES,
	STORY_TYPES,
} from "../../src/db/schema/vocabulary";

describe("content vocabularies (design decision 2)", () => {
	it("declares the canonical vocabularies", () => {
		expect(STORY_TYPES).toEqual(["tale", "book"]);
		expect(STORY_I18N_STATUSES).toEqual(["draft", "beta", "published"]);
		expect(AUDIO_STATUSES).toEqual(["pending", "generating", "qa", "ready", "error"]);
	});

	it("accepts every declared member", () => {
		for (const value of STORY_TYPES) expect(isStoryType(value)).toBe(true);
		for (const value of STORY_I18N_STATUSES) expect(isStoryI18nStatus(value)).toBe(true);
		for (const value of AUDIO_STATUSES) expect(isAudioStatus(value)).toBe(true);
	});

	it("rejects non-members", () => {
		for (const notAStatus of ["", "published ", "review", "processing", "ready?", "PUBLISHED"]) {
			expect(isStoryType(notAStatus)).toBe(false);
			expect(isStoryI18nStatus(notAStatus)).toBe(false);
			expect(isAudioStatus(notAStatus)).toBe(false);
		}
	});
});
