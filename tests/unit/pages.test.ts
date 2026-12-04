import { describe, expect, it } from "vitest";
import {
	allPageSegments,
	PAGE_SEGMENTS,
	pageLanguagePaths,
	pagePath,
	pageRouting,
	STATIC_PAGES,
} from "../../src/lib/pages";
import { resolveSection } from "../../src/lib/sections";

describe("localized static page addresses", () => {
	it("keeps English addresses and localizes German ones", () => {
		expect(pagePath("en", "imprint")).toBe("/en/imprint");
		expect(pagePath("de", "imprint")).toBe("/de/impressum");
		expect(pagePath("de", "about")).toBe("/de/ueber-uns");
		expect(pagePath("de", "privacy")).toBe("/de/datenschutz");
		expect(pagePath("de", "terms")).toBe("/de/agb");
		expect(pagePath("de", "refund")).toBe("/de/rueckerstattung");
		expect(pagePath("en", "pricing")).toBe("/en/pricing");
		expect(pagePath("de", "pricing")).toBe("/de/preise");
		expect(pagePath("de", "editorial-policy")).toBe("/de/redaktionelle-grundsaetze");
	});

	it("gives every language a segment for every page, unique within the language", () => {
		for (const segments of Object.values(PAGE_SEGMENTS)) {
			expect(Object.keys(segments).sort()).toEqual([...STATIC_PAGES].sort());
			expect(new Set(Object.values(segments)).size).toBe(STATIC_PAGES.length);
		}
	});

	it("lists the page's address per language for hreflang", () => {
		expect(pageLanguagePaths("imprint", ["en", "de"])).toEqual([
			{ lang: "en", path: "/en/imprint" },
			{ lang: "de", path: "/de/impressum" },
		]);
	});

	it("rewrites localized addresses to the page folders and redirects the folder-named ones", () => {
		const { rewrites, redirects } = pageRouting();
		expect(rewrites).toContainEqual({ source: "/de/impressum", destination: "/de/imprint" });
		expect(rewrites).toContainEqual({ source: "/de/preise", destination: "/de/pricing" });
		expect(redirects).toContainEqual({
			source: "/de/pricing",
			destination: "/de/preise",
			permanent: true,
		});
		expect(redirects).toContainEqual({
			source: "/de/imprint",
			destination: "/de/impressum",
			permanent: true,
		});
		// English addresses are the folder names: nothing to route.
		expect(rewrites.some((rule) => rule.source.startsWith("/en/"))).toBe(false);
		expect(redirects.some((rule) => rule.source.startsWith("/en/"))).toBe(false);
	});

	it("keeps [section] from swallowing a localized page segment", () => {
		for (const segment of allPageSegments()) {
			expect(resolveSection("de", segment)).toBeNull();
			expect(resolveSection("en", segment)).toBeNull();
		}
	});
});
