## Context

`add-story-pages` (C06) shipped the full public page tree with per-page titles and descriptions, and `add-audio-player` (C07) shipped the player. The `seo-discovery` baseline is implemented only where C06 reached: complete server-rendered pages, editorial identity, and episode navigation. Still missing — all binding today — are stable canonical addresses, hreflang alternates (localization spec "Alternate-language links"), structured data, per-language sitemaps, the crawler policy's account/admin disallowals, and the internal-linking requirement's collection and similar-stories links. The structured-data requirement names "the author of the original", but no schema column carries an author.

Fixed by earlier decisions and the current code:

- ISR everywhere public, `cacheComponents` off, `unstable_cache` wrappers in `src/lib/stories.ts` with the tag contract of `src/lib/cache-tags.ts` (`story:<id>`, `catalog:<lang>`, `lang:<lang>`); `POST /api/admin/revalidate` purges by tag.
- The query layer (`src/db/queries/content.ts`) is the single content read surface; published-only by default, beta on the explicit detail-page flag. `story_i18n`/`chapter_i18n` carry no `updated_at`; only the master `stories` row does.
- Migrations are additive-only (the C04 rule); migrations apply to remote D1 through the deploy scripts.
- Environment values reach server code through `getCloudflareContext({ async: true })` (the `artwork-server.ts` pattern: secrets/vars are not in `process.env`).
- CSP is nonce-free on public pages (inline JSON-LD scripts are allowed); noindex of non-launch builds is a build-time gate (`ALLOW_INDEXING`) in `next.config.ts` and `robots.ts`.
- English is the only enabled language; covers do not exist yet (C07 documented the lock-screen convention `covers/<lang>/<slug>-512.webp`); the pipeline owns cover production in fixed sizes including an OG JPEG (plan §7.10) and its publish step updates the sitemap (plan §7.7).

## Goals / Non-Goals

**Goals:**

- The baseline `seo-discovery` and `localization` requirements implemented in full: canonical, alternates, JSON-LD, sitemaps, crawler policy, internal linking.
- The two ADDED behaviours: social preview cards and sitemap discovery in robots.txt.
- Pure, unit-tested SEO logic in `src/lib/seo/` (the repo's testing pattern).
- Mechanisms ready for growth without rework: more languages (C17/C18), pipeline covers (C05), Search Console submission (C13).

**Non-Goals:**

- No podcast feed — `add-podcast-feed` (C09).
- No Search Console/Bing registration and no opening of indexing — `launch-free-mvp` (C13) owns the `ALLOW_INDEXING` production build; everything here must work correctly under the pre-launch noindex posture.
- No per-story cover production — the pipeline owns it (§7.10); this change defines the OG cover convention and the fallback.
- No llms.txt or per-story markdown endpoints (site plan §7.7: Google ignores them; optional).
- No `next/image` loader work, no performance work beyond what C06 shipped.
- No full hreflang clusters — with one enabled language the mechanism is exercised trivially (self + `x-default`); C17 completes clusters.

## Decisions

### 1. Site origin: a runtime `SITE_URL`, read like the audio base

Canonical, `og:url`, sitemap `loc`s and robots sitemap references all need an absolute origin. A new `SITE_URL` value follows the `PUBLIC_AUDIO_BASE_URL` pattern: set in `.dev.vars` locally (`http://localhost:8787`) and as a var per environment (production `https://fabaluna.com`, staging the workers.dev host), read server-side via `getCloudflareContext({ async: true })` in `src/lib/seo/site-url.ts` (pure builder separated for unit tests, same split as `artwork.ts`/`artwork-server.ts`). Every generated URL is composed server-side and emitted absolute, so `metadataBase` is not load-bearing (Next only errors on _relative_ URL fields without it); the root layout still sets `metadataBase` from the same helper via `generateMetadata` for consistency.

`robots.ts` is different: it is baked at build time (the `ALLOW_INDEXING` gate already treats it so), so its sitemap references use a build-time origin constant defaulting to `https://fabaluna.com` — only a production build ever emits the allow-branch, and production's origin is fixed.

### 2. Canonical + hreflang: built in `generateMetadata`, siblings from the query layer

A pure alternates builder (`src/lib/seo/alternates.ts`) composes `{ canonical, languages }` from a page path and sibling data; every public `generateMetadata` merges it in. Canonical is always the plain localized address (no query parameters — the "Alternate address" scenario of the baseline).

Story pages need their story's published sibling versions. The query layer gains one additive function, `listStoryVersionLangs(db, storyId)` — `(lang, slug)` pairs of `published` versions only — and the cached `StoryPage` payload carries them. No cache-contract change: `storyTags` already include the shared `story:<id>` tag, so publishing a sibling in another language purges this page's entry too and the cluster refreshes. Non-story pages (home, catalog, About, editorial policy, chooser) derive their `languages` map from `ENABLED_LANGUAGES` (UI languages are gated by the enabled list, not by review states), with `x-default` pointing at the English page per site plan §7.2.

### 3. JSON-LD: pure builders, server-rendered scripts, no new dependency

`src/lib/seo/jsonld.ts` builds plain objects; pages render `<script type="application/ld+json">` with `JSON.stringify(...).replace(/</g, "\\u003c")` exactly as the bundled JSON-LD guide prescribes. No `schema-dts` dependency — small hand-written types.

- Story pages (tale and book overview): `Audiobook` — `name`, `description`, `inLanguage`, `url`, `author` (the original author), `readBy` named to disclose AI narration, `duration` ISO 8601 from the sum of ready-audio `duration_s` when known, `isAccessibleForFree` from the free/paid reality — plus `BreadcrumbList` from the page's existing breadcrumbs.
- Episode pages: `BreadcrumbList` plus an `Audiobook` node for the chapter (title, `inLanguage`, `readBy`, `duration` from its ready audio, `partOf` the book).
- Home: `WebSite` + `Organization`.

The `author` data gap is closed with **migration 0003: `stories.original_author` (nullable TEXT, additive)**. The seed backfills its fixtures from the PD catalog data; the pipeline's source step (C05) imports it for real content. A null author omits the field — pages never invent one.

### 4. Sitemaps: one per language, dynamic per request

`src/app/[lang]/sitemap.ts` serves `/en/sitemap.xml`. It lists the home, catalog, collection hubs, story and episode pages, About and editorial policy of that language — every published, indexable page; beta and draft are excluded because the query layer's listing mode is published-only. `lastmod` comes from `stories.updated_at` for story and episode pages and `collections.created_at` for hubs; the timestamp-less static pages omit `lastmod` (optional in the protocol). Sitemap alternates (`alternates.languages`) are emitted for stories with published siblings.

The route is **dynamic** (spelled out with `export const dynamic = "force-dynamic"`): one D1 read per crawler hit — negligible — and the "SHALL update it when content is published" requirement holds with no cache wiring at all; the pipeline's publish step (§7.7) then needs no sitemap invalidation logic. Backing it, the query layer gains `listIndexablePages(db, lang)` returning stories (slug, type, updatedAt, chapter numbers) and collection hubs (slug, createdAt) in one round-trip set — the single read surface rule applies here too.

> **Amendment (implementation, 2026-11-27):** the tasks named `src/app/[lang]/sitemap.ts`, but a single sitemap metadata handler receives NO route parameters — next@16's metadata-route loader calls the default export bare (`const data = await handler()`, verified in `next-metadata-route-loader.js`), so it cannot know its language and every `/<lang>/sitemap.xml` would serve identical content. The same contract now lives in `src/app/[lang]/sitemap.xml/route.ts` (same addresses, same force-dynamic, same per-request read), with the language taken from the segment and the XML assembly in the pure, unit-tested `src/lib/seo/sitemap-xml.ts`. Disabled languages' sitemaps 404, mirroring their pages; alternates include only enabled-language siblings.

### 5. Crawler policy: a pure policy module, robots.ts over it

`src/lib/seo/crawler-policy.ts` exports the policy for both `ALLOW_INDEXING` branches; `src/app/robots.ts` becomes a thin call over it and the unit tests pin both branches. The allow-branch: `allow /` with `disallow` for `/dev`, `/api`, `/signin` — plus `/account` and `/admin` proactively, implementing the baseline's account/admin rule ahead of those routes existing (C11/C19). The AI crawlers of site plan §7.7 (GPTBot, ClaudeBot, PerplexityBot, Google-Extended) get explicit allow rules — the wildcard already permits them, so the rules are documentation with teeth. Sitemap references (decision 1's origin) appear only in the allow-branch, per the ADDED "Sitemap discovery" requirement. The disallow-all branch stays sitemap-free and unchanged in spirit (fail safe).

### 6. Open Graph cards: a static default card now, the cover convention later

`public/og-default.png` (1200×630) is committed and generated by a small committed script (`scripts/generate-og-default.ts`) that screenshots a local HTML template with Playwright — the repo already depends on Playwright, so no rasterizer dependency is added. Every page's metadata declares `openGraph` (title, description, absolute `url`, `siteName`, `locale`, the image with width/height/alt) and `twitter.card: "summary_large_image"`.

Per-story images follow a convention like C07's artwork: `covers/<lang>/<slug>-og.jpg` over `PUBLIC_AUDIO_BASE_URL`, built by a `coverOgUrl` helper beside `coverUrl`. Pages pass the helper's result (null until the pipeline produces covers); metadata falls back to the default card, so the "No cover produced yet" scenario holds from day one and flipping to real covers later is a pipeline-side change only.

_Dynamic per-page OG images via `next/og` `ImageResponse` were considered and rejected: it pulls satori/resvg WASM into the Worker runtime (an unproven path on `@opennextjs/cloudflare`), costs runtime CPU per card, and duplicates what §7.10 already assigns to pre-generated pipeline covers. A static default plus the convention gets every page a working card at zero runtime risk._

### 7. Internal linking completed: collection links and a related-stories block

Story pages link to their collection hub(s) (from the story's memberships with per-language slugs — carried on the cached `StoryPage` payload under the existing tags) and render a "similar stories" block: other published stories sharing a collection in the language, excluding the current story, capped at three, rendered as `StoryCard` links. Trade-off accepted: the related list is cached with the story page, so a story joining a collection later refreshes it only at that story's next revalidation; the pipeline publish step (C05) purges both the story and catalog tags, which closes the window in practice. The localization "Language demand signal", beta handling and slug stability rules are untouched.

### 8. Testing follows the repo's three levels

Unit: JSON-LD builders (Audiobook fields, duration math to ISO 8601, `<` escaping, null-author behaviour), alternates builder (canonical, sibling cluster, `x-default` → English), crawler policy (both branches, sitemap references only when indexing is open), sitemap assembly (entries, beta exclusion is the query layer's job but the assembly's shape is pinned), `coverOgUrl` (same validation shape as `coverUrl`), site-URL composition. E2E (Playwright on `pnpm preview`, existing seed fixtures): tale and episode pages emit canonical + `og:` tags + parseable JSON-LD with the AI-narration disclosure; `/en/sitemap.xml` lists the pigs tale, the Oz book and episodes, the collection hub and the static pages, and not the beta or draft fixtures; robots.txt keeps the disallow-all posture locally (the flag is absent in builds); hreflang self + `x-default` links present; related-stories and collection links visible on the pigs page. The existing `pages.spec.ts` and `player.spec.ts` must keep passing. Staging sweep and the production empty-catalog verification close the change; Search Console/Bing submission is recorded as deferred to C13.

## Risks / Trade-offs

- [The migration touches production D1] → additive-only nullable column, applied by the existing deploy scripts (the C04 precedent); no read path changes behaviour when the column is null.
- [A dynamic sitemap is a per-request DB read] → crawler-rate traffic, one indexed round-trip set; if it ever matters, an `unstable_cache` wrapper over `catalog:<lang>` tags is the drop-in fix.
- [JSON-LD injection] → builders scrub `<` per the bundled guide; content is our own reviewed text, and the scrub is defence in depth.
- [Related-stories staleness] → documented in decision 7; cosmetic staleness with a clear owner (the C05 publish step) for the fix.
- [robots.ts build-time origin] → only the allow-branch (production) emits sitemap references, and production's origin is a fixed constant; staging's disallow-all posture is unaffected.
- [Hreflang with one language looks like busywork] → the localization spec requires the links and C17 builds the clusters on exactly this mechanism; asserting it now pins the behaviour cheaply.
- [OG default card is language-neutral] → one card serves all languages until per-language art exists; the pipeline owns per-story art, and a per-language default is a one-file change later.

## Migration Plan

1. Implement locally against the seeded local D1; `pnpm check` green.
2. Playwright suite (including the device-matrix config) green on `pnpm preview`.
3. Push: CI deploys staging; the deploy script applies migration 0003 to staging D1; verify sitemap.xml, canonical/OG/JSON-LD in served HTML, robots posture, and that the seeded pages' preview cards resolve.
4. Manual production deploy (the workflow applies migration 0003 there); verify health, the noindex posture, isolation, and that the sitemap serves with the static pages only (production carries no content).
5. Rollback: redeploy the previous Worker version; the added column is inert for old code.

## Open Questions

None blocking. The default card's artwork and the `readBy` disclosure wording are owner-adjustable at verification without structural work; `SITE_URL` values per environment are recorded in the owner runbook step of the deploy tasks.
