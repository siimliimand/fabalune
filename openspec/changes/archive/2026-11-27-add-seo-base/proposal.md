## Why

The `seo-discovery` spec (`openspec/specs/seo-discovery/`) was written before any code and is still only partly implemented: C06 shipped the full server-rendered pages, the editorial identity and the episode navigation, but canonical addresses, hreflang alternates, structured data, per-language sitemaps and the crawler policy's completion are all still missing — binding requirements violated by omission. The site plan is explicit about why this is urgent: the free site ships before the paywall so that the search-indexing clock starts as early as possible (§10), and search is one of the two acquisition channels of Stage 1.

Two smaller gaps land here because no other change owns them: the internal-linking requirement's "similar stories" and collection links (C06 shipped only episode navigation), and the structured-data requirement's "author of the original", which no schema column carries yet.

## What Changes

- **Canonical + hreflang**: every public page declares its canonical address and its alternate-language links (published versions of the same story only, `x-default` → English), per the localization spec's "Alternate-language links".
- **Structured data**: JSON-LD on story, episode and home pages — `Audiobook` (language, duration, the AI-narration disclosure via `readBy`, the original author), `BreadcrumbList`, `WebSite` + `Organization`. Needs one additive migration: `stories.original_author` (the PD catalog carries the author; the schema does not).
- **Sitemaps**: one sitemap per language at `/<lang>/sitemap.xml` listing every published, indexable page with its last modification date — home, catalog, collection hubs, story and episode pages, About, editorial policy. Beta and draft versions are excluded (published-only query layer).
- **Crawler policy completed**: robots.txt gains the account/admin path disallowals (ahead of those routes existing), explicit allowals for the AI crawlers of site plan §7.7 (GPTBot, ClaudeBot, PerplexityBot, Google-Extended), and, when indexing is open, references to the per-language sitemaps.
- **Open Graph cards**: every public page declares `og:`/`twitter:` metadata with a working preview image — a static default card now, the pipeline-produced per-story cover later (§7.10 owns per-story art; the convention is defined here).
- **Internal linking completed**: story pages link to their collection hub and to similar stories (same collection, same language, published).

## Capabilities

None modified — the change implements the baseline `seo-discovery` and `localization` requirements without altering them. Two requirements are ADDED to `seo-discovery` for behaviour the baseline does not cover: social preview cards and sitemap discovery through the robots policy. The podcast feed stays `add-podcast-feed` (C09); Search Console/Bing submission and opening indexing stay `launch-free-mvp` (C13).

## Impact

- Code: new `src/lib/seo/` (site origin, JSON-LD builders, crawler policy, alternates/sitemap assembly — pure and unit-tested); `src/app/[lang]/sitemap.ts`; `src/app/robots.ts` rewritten over the policy module; canonical/OG metadata added to every public `generateMetadata`; JSON-LD rendered on story, episode and home pages; collection links + related-stories block on story pages; `public/og-default.png` plus the small script that generates it (Playwright screenshot — no new dependency).
- Database: migration 0003, additive only — `stories.original_author` (nullable TEXT); the seed backfills its fixtures; the pipeline (C05) imports the author from the PD catalog. Applied to local, staging and production D1 by the existing deploy scripts.
- No new runtime dependencies; no API, cache-tag or player changes. The noindex posture of non-launch builds is untouched.
