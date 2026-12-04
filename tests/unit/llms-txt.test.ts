import { describe, expect, it } from "vitest";
import { llmsTxt } from "../../src/lib/seo/llms-txt";

describe("llmsTxt", () => {
	const text = llmsTxt({ origin: "https://fabaluna.com", languages: ["en", "de"] });

	it("starts with the site name and states what it is", () => {
		expect(text.startsWith("# Fabaluna\n")).toBe(true);
		expect(text).toContain("narrated aloud by AI voices");
		expect(text).toContain("named human editor");
	});

	it("lists each language's catalog, editorial pages, feed and sitemap", () => {
		for (const url of [
			"https://fabaluna.com/en/stories",
			"https://fabaluna.com/de/geschichten",
			"https://fabaluna.com/en/editorial-policy",
			"https://fabaluna.com/de/redaktionelle-grundsaetze",
			"https://fabaluna.com/de/ueber-uns",
			"https://fabaluna.com/en/podcast.xml",
			"https://fabaluna.com/de/sitemap.xml",
			"https://fabaluna.com/de/impressum",
			"https://fabaluna.com/en/pricing",
			"https://fabaluna.com/de/preise",
		]) {
			expect(text).toContain(`(${url})`);
		}
	});

	it("only mentions the languages it is given", () => {
		const enOnly = llmsTxt({ origin: "https://fabaluna.com", languages: ["en"] });
		expect(enOnly).not.toContain("/de/");
	});
});
