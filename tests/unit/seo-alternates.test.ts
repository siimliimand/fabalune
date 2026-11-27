import { describe, expect, it } from "vitest";
import { buildAlternates, staticLanguagePaths } from "../../src/lib/seo/alternates";

describe("buildAlternates", () => {
	it("canonicales to the plain localized address", () => {
		const alternates = buildAlternates("https://fabaluna.com", "/en/stories/pigs", [
			{ lang: "en", path: "/en/stories/pigs" },
		]);
		expect(alternates.canonical).toBe("https://fabaluna.com/en/stories/pigs");
	});

	it("builds the sibling cluster with self and x-default → English", () => {
		const alternates = buildAlternates("https://fabaluna.com", "/en/stories/pigs", [
			{ lang: "en", path: "/en/stories/pigs" },
			{ lang: "de", path: "/de/geschichten/die-drei-schweinchen" },
		]);
		expect(alternates.languages).toEqual({
			en: "https://fabaluna.com/en/stories/pigs",
			de: "https://fabaluna.com/de/geschichten/die-drei-schweinchen",
			"x-default": "https://fabaluna.com/en/stories/pigs",
		});
	});

	it("keeps the current page in the map even without siblings (beta pages)", () => {
		// A beta en version's published-only sibling list is empty; the page
		// still carries self hreflang + canonical, never advertising itself
		// for other languages.
		const alternates = buildAlternates("https://fabaluna.com", "/en/stories/beta-tale", []);
		expect(alternates.languages).toEqual({
			en: "https://fabaluna.com/en/stories/beta-tale",
		});
		expect(alternates.languages["x-default"]).toBeUndefined();
	});

	it("keeps a noindex page's canonical honest", () => {
		const alternates = buildAlternates("https://fabaluna.com", "/de/geschichten/x", [
			{ lang: "en", path: "/en/stories/x" },
		]);
		expect(alternates.canonical).toBe("https://fabaluna.com/de/geschichten/x");
		expect(alternates.languages["x-default"]).toBe("https://fabaluna.com/en/stories/x");
	});
});

describe("staticLanguagePaths", () => {
	it("swaps the language segment per enabled language", () => {
		expect(staticLanguagePaths("/en/stories", ["en"])).toEqual([
			{ lang: "en", path: "/en/stories" },
		]);
		expect(staticLanguagePaths("/en/about", ["en", "de"])).toEqual([
			{ lang: "en", path: "/en/about" },
			{ lang: "de", path: "/de/about" },
		]);
	});
});
