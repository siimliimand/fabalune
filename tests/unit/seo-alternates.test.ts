import { describe, expect, it } from "vitest";
import { buildAlternates, staticLanguagePaths } from "../../src/lib/seo/alternates";
import {
	collectionVersionPaths,
	episodeVersionPaths,
	sectionLanguagePaths,
} from "../../src/lib/seo/page-metadata";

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

describe("root chooser alternates (harden-review-findings 3.1)", () => {
	it("emits no empty hreflang for the language-less root", () => {
		const alternates = buildAlternates(
			"https://fabaluna.com",
			"/",
			staticLanguagePaths("/", ["en", "de"]),
		);
		expect(alternates.canonical).toBe("https://fabaluna.com/");
		expect(alternates.languages).toEqual({
			en: "https://fabaluna.com/en",
			de: "https://fabaluna.com/de",
			"x-default": "https://fabaluna.com/en",
		});
		expect(Object.keys(alternates.languages)).not.toContain("");
	});
});

describe("section, hub and episode clusters (harden-review-findings 3.1)", () => {
	it("maps the catalog to each language's own section word", () => {
		const alternates = buildAlternates(
			"https://fabaluna.com",
			"/de/geschichten",
			sectionLanguagePaths("stories"),
		);
		expect(alternates.languages).toEqual({
			en: "https://fabaluna.com/en/stories",
			de: "https://fabaluna.com/de/geschichten",
			"x-default": "https://fabaluna.com/en/stories",
		});
	});

	it("maps hub siblings to per-language slugs under the collections word", () => {
		expect(
			collectionVersionPaths([
				{ lang: "de", slug: "brueder-grimm" },
				{ lang: "en", slug: "brothers-grimm" },
				// A disabled language has no pages — never advertised.
				{ lang: "fr", slug: "freres-grimm" },
			]),
		).toEqual([
			{ lang: "de", path: "/de/sammlungen/brueder-grimm" },
			{ lang: "en", path: "/en/collections/brothers-grimm" },
		]);
	});

	it("points episode siblings at the same episode, only where it exists", () => {
		const siblings = [
			{ lang: "en", slug: "oz" },
			{ lang: "de", slug: "der-zauberer-von-oz" },
		];
		expect(episodeVersionPaths(siblings, { en: [1, 2, 3], de: [1, 2, 3] }, 3)).toEqual([
			{ lang: "en", path: "/en/stories/oz/3" },
			{ lang: "de", path: "/de/geschichten/der-zauberer-von-oz/3" },
		]);
		// The de version stops at chapter 2: episode 3 has no de alternate.
		expect(episodeVersionPaths(siblings, { en: [1, 2, 3], de: [1, 2] }, 3)).toEqual([
			{ lang: "en", path: "/en/stories/oz/3" },
		]);
		// x-default follows the shared rule: the English episode.
		const alternates = buildAlternates(
			"https://fabaluna.com",
			"/de/geschichten/der-zauberer-von-oz/2",
			episodeVersionPaths(siblings, { en: [1, 2, 3], de: [1, 2] }, 2),
		);
		expect(alternates.languages["x-default"]).toBe("https://fabaluna.com/en/stories/oz/2");
	});
});
