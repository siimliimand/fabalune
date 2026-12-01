import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { LANGUAGE_SUGGEST_SCRIPT, pickSuggestedLanguage } from "../../src/lib/language-suggest";

/** Run the inline script against a fake document; returns the unhidden codes. */
function reveal(languages: string[] | undefined, language = "en"): string[] {
	const nodes: Record<string, { hidden: boolean }> = { en: { hidden: true }, de: { hidden: true } };
	runInNewContext(LANGUAGE_SUGGEST_SCRIPT, {
		navigator: { languages, language },
		document: {
			querySelector: (selector: string) => {
				const code = /data-suggest="(\w+)"/.exec(selector)?.[1] ?? "";
				return nodes[code] ?? null;
			},
		},
	});
	return Object.keys(nodes).filter((code) => !nodes[code]?.hidden);
}

describe("pickSuggestedLanguage (add-language-switcher 4.2)", () => {
	it("takes the first enabled language by primary subtag", () => {
		expect(pickSuggestedLanguage(["de-AT", "en-US"])).toBe("de");
		expect(pickSuggestedLanguage(["fr-FR", "en-GB", "de"])).toBe("en");
	});
	it("is null when nothing matches, incl. disabled Estonian", () => {
		expect(pickSuggestedLanguage(["et-EE", "fr"])).toBeNull();
		expect(pickSuggestedLanguage([])).toBeNull();
	});
});

describe("LANGUAGE_SUGGEST_SCRIPT matches pickSuggestedLanguage", () => {
	it("reveals only the matching line", () => {
		expect(reveal(["de-DE", "en"])).toEqual(["de"]);
		expect(reveal(["en-US"])).toEqual(["en"]);
	});
	it("reveals nothing without a match", () => {
		expect(reveal(["fr-FR", "et"])).toEqual([]);
	});
	it("falls back to navigator.language", () => {
		expect(reveal(undefined, "de-CH")).toEqual(["de"]);
	});
	it("never throws when navigator is odd", () => {
		expect(() => runInNewContext(LANGUAGE_SUGGEST_SCRIPT, {})).not.toThrow();
	});
});
