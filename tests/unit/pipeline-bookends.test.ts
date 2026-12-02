import { describe, expect, it } from "vitest";
import { loadBookendsSettings } from "../../pipeline/io/bookends-config";
import {
	bookendsDigest,
	bookendsSettingsSchema,
	checkBookends,
	episodePosition,
	fillBookendsPrompt,
	normalizeBookendText,
	wordCount,
} from "../../src/lib/pipeline/bookends";

const en = loadBookendsSettings("en");
const de = loadBookendsSettings("de");
const words = (n: number) => Array.from({ length: n }, () => "soft").join(" ");

describe("episodePosition", () => {
	it("maps tales and book episodes", () => {
		expect(episodePosition("tale", 1, 1)).toBe("tale");
		expect(episodePosition("book", 1, 5)).toBe("first");
		expect(episodePosition("book", 3, 5)).toBe("middle");
		expect(episodePosition("book", 5, 5)).toBe("last");
		expect(episodePosition("book", 1, 1)).toBe("last");
	});
});

describe("digest", () => {
	it("ignores whitespace and unicode form, not wording", () => {
		const a = { intro: "Hello  there", outro: "Good\nnight" };
		const b = { intro: " Hello there ", outro: "Good night" };
		expect(bookendsDigest(a)).toBe(bookendsDigest(b));
		expect(bookendsDigest(a)).not.toBe(bookendsDigest({ ...a, outro: "Sleep well" }));
		expect(normalizeBookendText("Nächstes".normalize("NFD"))).toBe("Nächstes".normalize("NFC"));
		expect(bookendsDigest({ intro: `${"Schlaf".normalize("NFD")}ä`, outro: "x" })).toBe(
			bookendsDigest({ intro: "Schlafä", outro: "x" }),
		);
	});
});

describe("checkBookends", () => {
	const good = {
		intro: "Welcome to tonight's story.",
		outro: "Next time we meet again. Goodnight.",
	};
	it("passes a good pair with no warnings", () => {
		expect(checkBookends(good, "middle", en)).toEqual({ problems: [], warnings: [] });
	});
	it("enforces word caps and non-empty", () => {
		expect(checkBookends({ intro: words(60), outro: words(50) }, "tale", en).problems).toEqual([]);
		const bad = checkBookends({ intro: words(61), outro: words(51) }, "tale", en).problems;
		expect(bad).toHaveLength(2);
		expect(checkBookends({ intro: " ", outro: "Goodnight." }, "tale", en).problems).toEqual([
			"the intro is empty",
		]);
	});
	it("refuses shouting and !!", () => {
		expect(
			checkBookends({ ...good, intro: "WELCOME to the story" }, "tale", en).problems,
		).toHaveLength(1);
		expect(checkBookends({ ...good, outro: "Goodnight!!" }, "tale", en).problems).toHaveLength(1);
		expect(
			checkBookends({ ...good, intro: "It is OK to rest. Welcome!" }, "tale", en).problems,
		).toEqual([]);
	});
	it("warns, softly, without goodnight or next-time wording", () => {
		const warnings = checkBookends({ intro: "Welcome.", outro: "The end." }, "first", en).warnings;
		expect(warnings).toHaveLength(2);
		expect(checkBookends({ intro: "Welcome.", outro: "Goodnight." }, "last", en).warnings).toEqual(
			[],
		);
		expect(
			checkBookends(
				{ intro: "Willkommen.", outro: "Morgen geht es weiter. Gute Nacht." },
				"middle",
				de,
			),
		).toEqual({
			problems: [],
			warnings: [],
		});
	});
});

describe("settings and prompt", () => {
	it("en and de settings load and validate", () => {
		expect(bookendsSettingsSchema.safeParse(en).success).toBe(true);
		expect(de.goodnightWords).toContain("gute nacht");
	});
	it("fillBookendsPrompt fills and rejects leftovers", () => {
		expect(fillBookendsPrompt("a {X} b", { X: "1" })).toBe("a 1 b");
		expect(() => fillBookendsPrompt("a {Y}", { X: "1" })).toThrow(/unfilled/);
		expect(wordCount("one  two\nthree")).toBe(3);
	});
});
