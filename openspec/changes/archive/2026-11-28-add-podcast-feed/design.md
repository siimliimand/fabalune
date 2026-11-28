## Context

The feed is the last unimplemented `seo-discovery` requirement, and everything it serves already exists.

- **Baseline (binding)**: seo-discovery "Podcast feed" — per language, a feed of the free tales; the feed description discloses AI voices; each item links to its story page. The scenarios pin "published English tales with their audio files and links to their pages, and no paid episodes" and a directory-readable show description. §9.2 names C09 the capability's completing change; the "Feed addresses" delta this change ADDs pins the address contract the baseline leaves open.
- **audio-delivery already holds**: free masters are MP3 CBR 96 kbps mono 44.1 kHz ("Portable file format") at public addresses ("Public delivery of free audio") — `PUBLIC_AUDIO_BASE_URL` composed with a `r2_key` validated by the r2-key schema, exactly what the stream redirect 302s to. Podcast apps need precisely that: a direct, unauthenticated, range-capable MP3 URL per item. No new delivery path.
- **content-pipeline already requires it**: "Publishing a language version … publishing a free tale's audio SHALL also add it to that language's podcast feed". A force-dynamic route satisfies this with zero publish-side work: the feed reads D1 per request, so the first fetch after publish includes the tale — C08's sitemap decision (design decision 4, force-dynamic over ISR), applied a second time.
- **Plan §7.2 lists `feed:<lang>`** among the revalidation tags — written when the feed was assumed ISR-cached like pages. The sitemap route already deviated for the same reason (recorded amendment in add-seo-base); the feed follows it. The tag stays intentionally unused and out of `src/lib/cache-tags.ts`: that file documents an exact-strings contract, and dead entries rot it.
- **The route pattern is proven**: `src/app/[lang]/sitemap.xml/route.ts` — `isLang` gate → 404, `getSiteUrl()` origin, `force-dynamic`, explicit content type. `next-intl` runs without middleware; route handlers have no page locale context (`src/lib/i18n/request.ts` documents that `requestLocale` exists only under `[lang]` pages), so translated strings need the explicit form `getTranslations({ locale })`.
- **The query layer is the single content read surface**: published-only defaults with `visibleInMarket(lang, now)` restrictions applied in SQL — pages and documents must not bypass it. `stories.type` ∈ `tale | book`; a tale has exactly one chapter; `audio_assets` carries the ready master (`version`, `r2_key`, `bytes`, `duration_s`). The seed's published fixtures all carry `reviewed_at`.
- **Covers don't exist**: §7.10 puts them in the pipeline later; the player's artwork convention yields null today. Apple and Spotify require square channel art (≥ 1400×1400) to accept a show, and the committed `og-default.png` is 1200×630 — the wrong shape.
- **Site plan §5** frames the product intent: the free tales run as a show on Spotify/Apple/others, AI narration disclosed in the show description, each episode ends with "the full books are at fabaluna.com". That closing line is a narration convention owned by the pipeline's retell prompts — not this change.

## Goals / Non-Goals

**Goals:**

- A valid, directory-ready per-language feed at a stable address, with the AI disclosure where directories read it.
- The last `seo-discovery` requirement implemented, completing the capability (per §9.2).
- Tests at the repo's three levels; no new dependency, migration, or pipeline change; the Worker bundle gains one dynamic route.

**Non-Goals:**

- No directory submission — Spotify/Apple accounts and submission are owner content work before C13 opens indexing; the runbook records the checklist.
- No per-item cover art (waits for real covers, §7.10) and no covers production.
- No book or paid-episode feeds; no German feed content (C17/C18 supply the strings and the catalogue).
- No feed-discovery UI (page badges, autodiscovery `<link>`) — directories and apps are the consumers; a later change can add UI if wanted.
- No pagination or per-market feeds — a 12–15-tale catalogue is one document, and podcast feeds have no geo targeting (market rules are enforced at publish time, decision 2).

## Decisions

### 1. Route: the sitemap precedent, again

`src/app/[lang]/podcast.xml/route.ts`: `isLang` gate → 404 for unknown or disabled languages, `force-dynamic`, content type `application/rss+xml`, origin from `getSiteUrl()`. No cache tags, no ISR: one D1 read per directory poll (directories poll daily; negligible), and content-pipeline's "publish adds to the feed" holds with no invalidation logic. **Amendment recorded against plan §7.2**: `feed:<lang>` stays unused — if directory traffic ever justifies caching, ISR + that tag is the documented upgrade path (a one-line addition to `cache-tags.ts` then).

### 2. Items: published tales only

The baseline scenario names tales and forbids paid episodes; books mix free and paid chapters, so a book is either partially paywalled inside the feed or misrepresents the show. The new `listFeedItems(db, lang)` filters `stories.type = 'tale'`, both `stories.status` and `story_i18n.status` published, and applies `visibleInMarket(lang, now)` — a market-restricted version can never be published (the C05 publish gate refuses it), so the feed inherits the restriction rule through the shared SQL predicate: Winnie-the-Pooh stays out until its restriction lapses, with no feed-specific logic.

### 3. pubDate: sign-off time, never edit time

`story_i18n.reviewed_at ?? stories.created_at`, ordered newest-first. `stories.updated_at` changes on any edit and would silently reshuffle episode dates in podcast apps, which treat pubDate as the release date; `reviewed_at` is the moment a version became publishable and is stable thereafter. The `created_at` fallback keeps draft-to-published paths honest before any review timestamp exists.

### 4. Enclosures and identities: reuse the two proven contracts

The enclosure is the public free-audio address — `PUBLIC_AUDIO_BASE_URL` + the audio row's `r2_key`, validated with the same r2-key schema the stream redirect uses before composition (a corrupt key must never emit a junk URL); the latest `ready` version per tale wins; `type="audio/mpeg"`, `length` = `bytes`, `<itunes:duration>` = seconds. The GUID is the tale page URL with `isPermaLink="true"` — content-catalog "Story addresses" already guarantees that address never changes, so no second id convention is invented.

### 5. Copy: next-intl with the locale passed explicitly

A `feed` namespace in `src/messages/en.json`: channel title, show description (carrying the AI-narration disclosure — the baseline's directory-readable scenario reads this text), and the episode description template (summary + site link). The handler calls `getTranslations({ locale: lang, namespace: "feed" })` because route handlers have no `requestLocale` context (documented in `src/lib/i18n/request.ts`). German strings arrive with C17/C18; the site name and AI-voice constants already live in `src/lib/seo/jsonld.ts` (`SITE_NAME`) where shared identity is needed.

### 6. Channel art: committed, generated, language-neutral

`scripts/generate-podcast-art.ts` screenshots a 1400×1400 HTML template with Playwright (the og-default precedent — no rasterizer dependency) into `public/podcast-art.png`, kept ≤ 512 kB (Apple's limit). The channel `<itunes:image>` uses its absolute URL; items carry no image, and Apple falls back to channel art when items have none — real per-episode covers arrive with §7.10 and can be added then without format changes.

### 7. Channel metadata: directory-complete

`<language>` from the validated route param; `<itunes:explicit>false</itunes:explicit>`; category Kids & Family (Stories for Children subcategory) — the market the competitors in site plan §5 publish into; author/owner name from `SITE_NAME`; `<itunes:owner>` carries a placeholder email constant in the serializer's channel config, owner-updatable before submission (no email identity exists yet — the runbook notes it). `<itunes:type>episodic</itunes:type>`: tales are standalone episodes, not a serial.

### 8. XML: a pure serializer with pinned tests

`src/lib/seo/podcast-feed.ts` mirrors `sitemap-xml.ts`'s split: entry/channel types plus `podcastFeedXml()`, local `escapeXml`, RFC-822 dates via `Date.prototype.toUTCString` (V8 emits RFC-822, which RSS requires), the iTunes namespace declared on `<rss>`. Unit tests pin escaping, the empty feed, field mapping, disclosure presence, and ordering — the route handler only validates the language, reads the origin, queries and serializes.

### 9. Verification posture: three levels, staging, then a no-content production check

Workers tests extend `tests/workers/content-queries.test.ts` (tales only; beta/draft/restricted/book excluded; latest ready version picked). E2E extends `e2e/seo.spec.ts` (valid RSS root with namespaces, one item per seeded tale with enclosure/page/duration, no books or beta fixtures, the disclosure string present, `/de/podcast.xml` → 404, content-type header). Staging sweep on the seeded catalogue; production deploy verified as a valid empty channel with health, noindex posture and isolation (0 content rows) unchanged — the same posture the sitemap showed at launch (exactly the static pages). No production content is published.

## Risks / Trade-offs

- [Apple rejects the show at submission] → the feed meets the iTunes acceptance requirements (art shape and size, explicit flag, owner block, category); submission itself is a runbook checklist. The residual risk lands in content work, not code.
- [Feed rules drift from page rules] → the visibility predicate is the query layer's shared code, not a copy; the workers tests pin the exclusions exactly like `listIndexablePages`' do.
- [Directory polls cost more than expected] → force-dynamic is one indexed D1 read per hit; the ISR + `feed:<lang>` upgrade path is documented (decision 1) if traffic ever justifies it.
- [reviewed_at is null on some published row] → the created_at fallback keeps a valid RFC-822 date; the seed and the pipeline both set reviewed_at on publishable versions.
- [Empty production feed confuses a directory] → pre-launch production is contentless by design; submission happens with content before C13. A valid empty channel is still valid RSS.

## Migration Plan

No database migration. 1) Local: unit + workers + e2e green, `pnpm check` green (the new route adds no bundle weight — it is server-only and never statically rendered). 2) CI deploys staging; sweep the seeded catalogue. 3) Manual production deploy: route live, empty channel, health/noindex/isolation re-verified. 4) Rollback: redeploy the previous Worker — the change is one additive route plus assets; no schema, no data, no cache contract touched.

## Open Questions

None blocking. The directory accounts, the owner email for `<itunes:owner>`, and the submission timing are owner tasks recorded in the runbook (decision 7).
