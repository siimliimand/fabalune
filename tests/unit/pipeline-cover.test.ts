import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	AUTHOR_LINE,
	buildImagePrompt,
	type CoverBrief,
	type CoverStyle,
	checkCoverText,
	coverBriefSchema,
	coverItemKey,
	coverMasterKey,
	expectedLines,
	formatBrief,
	GENERIC_TRADEMARK_RULES,
	normalizeCoverText,
	promptBody,
	validateAltText,
} from "../../src/lib/pipeline/cover";
import {
	COVER_IMAGE_TOKENS_ESTIMATE,
	estimateImageRequest,
	priceReportedCost,
} from "../../src/lib/pipeline/pricing";
import { coverAssetPath, episodeSegment, isCoverKey } from "../../src/lib/player/artwork";

// add-story-covers: the pure cover logic — prompt assembly, the title check,
// alt text, keys and pricing.

const style: CoverStyle = {
	id: "house",
	version: 1,
	name: "House",
	prompt: "Hand-painted gouache, soft daylight, muted warm palette.",
	typography: "Hand-lettered storybook serif.",
	palette: ["#C9A15B", "#8FA58A"],
};

const brief: CoverBrief = coverBriefSchema.parse({
	characters: [
		{ name: "Dorothy", description: "a girl of about 9 in a plain grey dress and silver shoes" },
		{ name: "Toto", description: "a small black terrier" },
	],
	setting: "Kansas prairie farmhouse, late summer afternoon",
	keyObjects: ["silver shoes"],
	coverScene: "Dorothy holds Toto on the farmhouse step, looking at the sky.",
	mood: ["curious", "warm", "brave"],
	episodes: { "03": { coverScene: "Dorothy helps the Scarecrow down from his pole." } },
});

function template(): string {
	return promptBody(
		readFileSync(join(import.meta.dirname, "../../pipeline/prompts/cover-image.md"), "utf8"),
	);
}

describe("buildImagePrompt (task 2.4)", () => {
	it("keeps the title verbatim, umlauts and all, and adds the author line", () => {
		const prompt = buildImagePrompt(template(), {
			text: { title: "Hänsel und Gretel" },
			style,
			trademarkChecks: [],
			story: formatBrief(brief),
		});
		expect(prompt).toContain('Title: "Hänsel und Gretel"');
		expect(prompt).toContain(`Author line: "${AUTHOR_LINE}"`);
		expect(prompt).not.toContain("Episode title");
		expect(prompt).not.toMatch(/\{[A-Z_]+\}/);
	});

	it("always carries the generic trademark rules, plus the story's list", () => {
		const prompt = buildImagePrompt(template(), {
			text: { title: "Snow White" },
			style,
			trademarkChecks: ["No red hair bow."],
			story: formatBrief(brief),
		});
		for (const rule of GENERIC_TRADEMARK_RULES) {
			expect(prompt).toContain(rule);
		}
		expect(prompt).toContain("- No red hair bow.");
	});

	it("puts the episode title on an episode cover", () => {
		const prompt = buildImagePrompt(template(), {
			text: { title: "The Wonderful Wizard of Oz", episodeTitle: "The Rescue of the Scarecrow" },
			style,
			trademarkChecks: [],
			story: formatBrief(brief, 3),
		});
		expect(prompt).toContain('Episode title: "The Rescue of the Scarecrow"');
		expect(prompt).toContain("Dorothy helps the Scarecrow down");
		expect(prompt).toContain("silver shoes");
	});

	it("refuses an unfilled placeholder", () => {
		expect(() =>
			buildImagePrompt("Make {TITLE} {STYLE}", {
				text: { title: "x" },
				style,
				trademarkChecks: [],
				story: "y",
			}),
		).toThrow(/\{TITLE\}/);
	});

	it("the no-text fallback template needs no text block", () => {
		const noText = promptBody(
			readFileSync(
				join(import.meta.dirname, "../../pipeline/prompts/cover-image-notext.md"),
				"utf8",
			),
		);
		const prompt = buildImagePrompt(noText, {
			text: null,
			style,
			trademarkChecks: [],
			story: formatBrief(brief),
		});
		expect(prompt.replace(/\s+/g, " ")).toContain("WITHOUT ANY TEXT");
		expect(prompt).not.toContain("Title:");
	});
});

describe("formatBrief (decision 4a)", () => {
	it("uses the book's characters with the episode's own scene", () => {
		const text = formatBrief(brief, 3);
		expect(text).toContain("Dorothy: a girl of about 9");
		expect(text).toContain("COVER SCENE: Dorothy helps the Scarecrow");
		expect(text).not.toContain("farmhouse step");
	});

	it("refuses an episode without a scene", () => {
		expect(() => formatBrief(brief, 4)).toThrow(/episode 4/);
	});
});

describe("checkCoverText (task 3.4)", () => {
	const tale = { title: "Hänsel und Gretel" };

	it("passes an exact read", () => {
		expect(checkCoverText(["Hänsel und Gretel", "fabaluna.com"], tale)).toEqual({ ok: true });
	});

	it("ignores case and line breaks (stylized all-caps, wrapped titles)", () => {
		expect(checkCoverText(["HÄNSEL UND", "GRETEL", "FABALUNA.COM"], tale)).toEqual({ ok: true });
	});

	it("tolerates decomposed Unicode (NFD) from the reader", () => {
		const nfd = "Hänsel und Gretel".normalize("NFD");
		expect(checkCoverText([nfd, "fabaluna.com"], tale).ok).toBe(true);
	});

	it.each([
		["a dropped umlaut", ["Hansel und Gretel", "fabaluna.com"]],
		["ß written as ss", ["Die Strasse", "fabaluna.com"]],
		["a Polish ł read as l", ["Czerwony Kapturek i wilk", "fabaluna.com"]],
	])("fails %s", (_label, lines) => {
		const titles: Record<string, string> = {
			"a dropped umlaut": "Hänsel und Gretel",
			"ß written as ss": "Die Straße",
			"a Polish ł read as l": "Czerwony Kapturek i wiłk",
		};
		const result = checkCoverText(lines, { title: titles[_label] });
		expect(result.ok).toBe(false);
	});

	it("fails a missing author line", () => {
		const result = checkCoverText(["Hänsel und Gretel"], tale);
		expect(result).toEqual({ ok: false, problems: ['missing or misspelled: "fabaluna.com"'] });
	});

	it("fails extra text anywhere", () => {
		expect(checkCoverText(["Once upon a time", "Hänsel und Gretel", "fabaluna.com"], tale).ok).toBe(
			false,
		);
		expect(checkCoverText(["Hänsel und Gretel", "fabaluna.com", "©2026"], tale).ok).toBe(false);
	});

	it("needs both the book title and the episode title on an episode cover", () => {
		const episode = { title: "Der Zauberer von Oz", episodeTitle: "Die Vogelscheuche" };
		expect(expectedLines(episode)).toEqual([
			"Der Zauberer von Oz",
			"Die Vogelscheuche",
			AUTHOR_LINE,
		]);
		expect(
			checkCoverText(["Der Zauberer von Oz", "Die Vogelscheuche", "fabaluna.com"], episode).ok,
		).toBe(true);
		expect(checkCoverText(["Der Zauberer von Oz", "fabaluna.com"], episode).ok).toBe(false);
	});

	it("normalizes curly quotes and whitespace", () => {
		expect(normalizeCoverText("  The  ‘Ugly’\nDuckling ")).toBe("the 'ugly' duckling");
	});
});

describe("validateAltText", () => {
	it("refuses missing or overlong alt text", () => {
		expect(validateAltText(null)).toMatch(/missing/);
		expect(validateAltText("   ")).toMatch(/missing/);
		expect(validateAltText("x".repeat(126))).toMatch(/126 characters/);
		expect(validateAltText("Hänsel und Gretel: two children on a forest path")).toBeNull();
	});
});

describe("cover keys", () => {
	it("story and episode public keys follow the flat convention", () => {
		expect(coverAssetPath("de", "haensel-und-gretel", "1200")).toBe(
			"covers/de/haensel-und-gretel-1200.webp",
		);
		expect(coverAssetPath("en", "wonderful-wizard-of-oz", "og", 3)).toBe(
			"covers/en/wonderful-wizard-of-oz-e03-og.jpg",
		);
		expect(episodeSegment(12)).toBe("e12");
		expect(() => episodeSegment(0)).toThrow();
	});

	it("isCoverKey accepts only documented cover keys", () => {
		expect(isCoverKey("covers/en/snow-white-512.webp")).toBe(true);
		expect(isCoverKey("covers/en/oz-e03-1400.jpg")).toBe(true);
		expect(isCoverKey("covers/en/snow-white.png")).toBe(false);
		expect(isCoverKey("covers/en/../secret-512.webp")).toBe(false);
		expect(isCoverKey("covers/EN/snow-white-512.webp")).toBe(false);
	});

	it("manifest item and master keys", () => {
		expect(coverItemKey("image")).toBe("cover:image");
		expect(coverItemKey("approval", 3)).toBe("cover:approval:e03");
		expect(coverMasterKey("oz", "de", 2, 3)).toBe("covers-master/oz/de/e03/v2.png");
		expect(coverMasterKey("oz", "de", 1)).toBe("covers-master/oz/de/v1.png");
	});
});

describe("cover pricing (task 1.3)", () => {
	it("records the provider-reported charge in micro-dollars", () => {
		expect(priceReportedCost("img", 0.044735).costMicros).toBe(44_735);
	});

	it("refuses a missing or nonsense charge — a cover is never free by accident", () => {
		expect(() => priceReportedCost("img", undefined)).toThrow(/usable cost/);
		expect(() => priceReportedCost("img", -1)).toThrow();
		expect(() => priceReportedCost("img", Number.NaN)).toThrow();
	});

	it("estimates a medium cover near the measured $0.045", () => {
		const estimate = estimateImageRequest("openai/gpt-image-2.6-sunburst", 2_400);
		// 600 prompt tokens × $8/M + 1,500 image tokens × $30/M
		expect(estimate.costMicros).toBe(600 * 8 + COVER_IMAGE_TOKENS_ESTIMATE * 30);
		expect(estimate.costMicros).toBeGreaterThan(40_000);
		expect(estimate.costMicros).toBeLessThan(60_000);
	});
});
