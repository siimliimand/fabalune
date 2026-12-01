import { describe, expect, it } from "vitest";
import { ENABLED_LANGUAGES } from "../../src/lib/languages";
import { otherLanguageLinks, staticLanguagePaths } from "../../src/lib/seo/alternates";

describe("otherLanguageLinks (add-language-switcher 1.1)", () => {
	it("excludes the current language and names the rest in their own language", () => {
		const links = otherLanguageLinks("en", [
			{ lang: "en", path: "/en/stories/a" },
			{ lang: "de", path: "/de/geschichten/b" },
		]);
		expect(links).toEqual([{ lang: "de", name: "Deutsch", href: "/de/geschichten/b" }]);
	});

	it("drops languages that are not enabled", () => {
		const links = otherLanguageLinks("en", [
			{ lang: "et", path: "/et/lood/x" },
			{ lang: "fr", path: "/fr/histoires/x" },
		]);
		expect(links).toEqual([]);
	});

	it("follows the order of ENABLED_LANGUAGES, whatever the input order", () => {
		const reversed = [...ENABLED_LANGUAGES].reverse().map((lang) => ({ lang, path: `/${lang}` }));
		const links = otherLanguageLinks("zz", reversed);
		expect(links.map((link) => link.lang)).toEqual([...ENABLED_LANGUAGES]);
	});

	it("is empty for a single version", () => {
		expect(otherLanguageLinks("en", [{ lang: "en", path: "/en/stories/a" }])).toEqual([]);
		expect(otherLanguageLinks("en", [])).toEqual([]);
	});

	it("builds home links from staticLanguagePaths", () => {
		const links = otherLanguageLinks("de", staticLanguagePaths("/de", ENABLED_LANGUAGES));
		expect(links).toEqual([{ lang: "en", name: "English", href: "/en" }]);
	});
});
