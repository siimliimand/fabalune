/**
 * The crawler policy (add-seo-base task 1.5, design decision 5) — a pure
 * module exporting the robots.txt content for BOTH `ALLOW_INDEXING` states,
 * so `src/app/robots.ts` is a thin call over it and the unit tests pin both
 * branches.
 *
 * Disallowed (every pre-launch build — the flag is absent): disallow-all,
 * and NO sitemap references (the ADDED "Sitemap discovery" requirement — a
 * policy that blocks crawling must not advertise a sitemap).
 *
 * Allowed (only `launch-free-mvp`'s production build): everything is
 * crawlable except the private dev surface, the API, sign-in — and the
 * account/admin areas proactively, ahead of those routes existing (C11/C19).
 * The AI crawlers of site plan §7.7 get explicit allow rules carrying the
 * same disallow list (a named group replaces the wildcard for that crawler). The sitemap
 * references cover every enabled language's per-language sitemap.
 */

import type { MetadataRoute } from "next";

import { siteUrl } from "./site-url";

/**
 * The AI crawlers the site plan explicitly welcomes (§7.7) — named one by one
 * (fix-site-review-findings task 3.3, owner decision 2026-12-02: fully open,
 * no crawler blocked). Search and retrieval agents fetch pages to answer a
 * user's question or to build an assistant's search index; training crawlers
 * collect text for models. Every one is allowed, each repeating the disallow
 * list below, because a named group REPLACES the wildcard group for that
 * crawler. Unnamed crawlers fall under `*` and are allowed the same way.
 */
export const AI_CRAWLERS = [
	// OpenAI
	"GPTBot",
	"OAI-SearchBot",
	"ChatGPT-User",
	// Anthropic
	"ClaudeBot",
	"Claude-SearchBot",
	"Claude-User",
	// Perplexity
	"PerplexityBot",
	"Perplexity-User",
	// Google and Apple opt-out tokens for AI training and Apple Intelligence
	"Google-Extended",
	"Applebot-Extended",
	// Open datasets and other assistants' collectors
	"CCBot",
	"Bytespider",
	"meta-externalagent",
] as const;

/**
 * Paths uncrawlable even when the site is indexed: the private dev surface,
 * the API, sign-in, the account/admin areas (which exist from C11/C19 —
 * the policy forbids them ahead of time so the routes can never leak), and
 * the token-gated unsubscribe page (add-weekly-email task 2.6 — a page per
 * bearer link, never a listing).
 *
 * The bare paths match only an unprefixed address; the language-prefixed
 * real ones (/{lang}/signin, /{lang}/account, /{lang}/unsubscribe —
 * add-free-accounts design decision 6, add-weekly-email task 2.2) need
 * Google's robots wildcard form (a star between slashes), so both forms
 * are listed. Behaviour is unchanged — the same areas excluded under both
 * spellings.
 */
const DISALLOWED_PATHS = [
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
] as const;

export type CrawlerPolicyInput = {
	allowIndexing: boolean;
	/**
	 * The origin for the sitemap references. robots.txt is baked at build
	 * time, so callers pass a build-time constant (decision 1): only an
	 * indexing-allowed build — production — ever uses it.
	 */
	origin: string;
	/** The enabled languages, whose sitemaps are referenced. */
	languages: readonly string[];
};

/** The robots.txt content for the given indexing state. */
export function crawlerPolicy(input: CrawlerPolicyInput): MetadataRoute.Robots {
	if (!input.allowIndexing) {
		// Block every crawler from the entire site, advertise nothing.
		return { rules: { userAgent: "*", disallow: "/" } };
	}

	return {
		rules: [
			{
				userAgent: "*",
				allow: "/",
				disallow: [...DISALLOWED_PATHS],
			},
			// A crawler obeys only its MOST SPECIFIC group, so a named group
			// that carried just `allow: /` would ignore the wildcard's
			// disallow list — each AI group repeats it.
			...AI_CRAWLERS.map((userAgent) => ({
				userAgent,
				allow: "/",
				disallow: [...DISALLOWED_PATHS],
			})),
		],
		// The index first (the one address for Search Console and Bing), then
		// each language's own sitemap.
		sitemap: [
			siteUrl(input.origin, "/sitemap.xml"),
			...input.languages.map((lang) => siteUrl(input.origin, `/${lang}/sitemap.xml`)),
		],
	};
}
