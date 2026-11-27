import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_URL, normalizeSiteUrl, siteUrl } from "../../src/lib/seo/site-url";

describe("normalizeSiteUrl", () => {
	it("trims whitespace and trailing slashes", () => {
		expect(normalizeSiteUrl("https://fabaluna.com/")).toBe("https://fabaluna.com");
		expect(normalizeSiteUrl("  https://fabaluna.com/// ")).toBe("https://fabaluna.com");
		expect(normalizeSiteUrl("http://localhost:8787")).toBe("http://localhost:8787");
	});

	it("yields null for empty values", () => {
		expect(normalizeSiteUrl(null)).toBeNull();
		expect(normalizeSiteUrl(undefined)).toBeNull();
		expect(normalizeSiteUrl("   ")).toBeNull();
	});
});

describe("siteUrl", () => {
	it("joins the origin and the path without double slashes", () => {
		expect(siteUrl("https://fabaluna.com", "/en")).toBe("https://fabaluna.com/en");
		expect(siteUrl("https://fabaluna.com/", "/en")).toBe("https://fabaluna.com/en");
		expect(siteUrl("https://fabaluna.com", "en/stories")).toBe("https://fabaluna.com/en/stories");
	});

	it("falls back to the fixed production origin", () => {
		expect(DEFAULT_SITE_URL).toBe("https://fabaluna.com");
		expect(siteUrl("", "/en")).toBe("https://fabaluna.com/en");
		expect(siteUrl("   ", "/en")).toBe("https://fabaluna.com/en");
	});
});
