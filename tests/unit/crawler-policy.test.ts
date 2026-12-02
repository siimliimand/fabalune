import { describe, expect, it } from "vitest";
import { AI_CRAWLERS, crawlerPolicy } from "../../src/lib/seo/crawler-policy";

const ORIGIN = "https://fabaluna.com";

describe("crawlerPolicy", () => {
	it("disallows everything and references no sitemap when indexing is closed", () => {
		const policy = crawlerPolicy({ allowIndexing: false, origin: ORIGIN, languages: ["en"] });
		expect(policy.rules).toEqual({ userAgent: "*", disallow: "/" });
		// The ADDED "Sitemap discovery" requirement: no sitemap while blocked.
		expect(policy.sitemap).toBeUndefined();
	});

	it("allows the site, disallows the private paths, and lists every language's sitemap when open", () => {
		const policy = crawlerPolicy({
			allowIndexing: true,
			origin: ORIGIN,
			languages: ["en", "de"],
		});
		const rules = policy.rules as Array<{ userAgent: string; allow?: string; disallow?: string[] }>;
		expect(rules[0]).toEqual({
			userAgent: "*",
			allow: "/",
			// The dev surface, API and sign-in were already disallowed; the
			// account/admin areas are blocked ahead of existing (C11/C19).
			// add-free-accounts decision 6 adds the wildcard forms: the real
			// routes are language-prefixed (/{lang}/signin, /{lang}/account),
			// and a bare `Disallow: /signin` does not match /en/signin.
			// add-weekly-email task 2.6 adds the token-gated unsubscribe page
			// (both spellings, same convention).
			disallow: [
				"/dev",
				"/api",
				"/signin",
				"/account",
				"/admin",
				"/unsubscribe",
				"/*/signin",
				"/*/account",
				"/*/admin",
				"/*/unsubscribe",
			],
		});
		// The AI crawler rules follow the wildcard rule — and repeat its
		// disallow list: a crawler obeys only its most specific group.
		expect(rules.slice(1).map((rule) => rule.userAgent)).toEqual([...AI_CRAWLERS]);
		for (const rule of rules.slice(1)) {
			expect(rule.allow).toBe("/");
			expect(rule.disallow).toEqual(rules[0]?.disallow);
		}
		expect(policy.sitemap).toEqual([
			"https://fabaluna.com/sitemap.xml",
			"https://fabaluna.com/en/sitemap.xml",
			"https://fabaluna.com/de/sitemap.xml",
		]);
	});

	it("explicitly allows the site plan's AI crawlers", () => {
		const policy = crawlerPolicy({ allowIndexing: true, origin: ORIGIN, languages: ["en"] });
		const rules = policy.rules as Array<{ userAgent: string; allow?: string }>;
		const aiRules = rules.filter((rule) =>
			(AI_CRAWLERS as readonly string[]).includes(rule.userAgent),
		);
		expect(aiRules).toHaveLength(AI_CRAWLERS.length);
		for (const rule of aiRules) {
			expect(rule.allow).toBe("/");
		}
		expect(rules.some((rule) => rule.userAgent === "GPTBot")).toBe(true);
		expect(rules.some((rule) => rule.userAgent === "Google-Extended")).toBe(true);
	});
});

describe("named AI crawlers (fix-site-review-findings 3.3)", () => {
	it("names every search, retrieval and training agent, none blocked", () => {
		for (const agent of [
			"GPTBot",
			"OAI-SearchBot",
			"ChatGPT-User",
			"ClaudeBot",
			"Claude-SearchBot",
			"Claude-User",
			"PerplexityBot",
			"Perplexity-User",
			"Google-Extended",
			"Applebot-Extended",
			"CCBot",
			"Bytespider",
			"meta-externalagent",
		]) {
			expect(AI_CRAWLERS as readonly string[]).toContain(agent);
		}
		const { rules } = crawlerPolicy({
			allowIndexing: true,
			origin: "https://fabaluna.com",
			languages: ["en"],
		}) as { rules: Array<{ userAgent: string; allow?: string; disallow?: string | string[] }> };
		for (const rule of rules) {
			expect(rule.allow).toBe("/");
			expect(rule.disallow).not.toContain("/");
			expect(rule.disallow).toContain("/account");
		}
	});
});
