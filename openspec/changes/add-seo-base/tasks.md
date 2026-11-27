## 1. Foundations (migration, env, pure modules)

- [x] 1.1 Migration 0003 (additive): `stories.original_author` nullable TEXT via drizzle-kit; extend the schema table; seed backfills its fixtures' authors from the PD catalog; existing rows/ULIDs untouched
- [x] 1.2 Create `src/lib/seo/site-url.ts` (pure path composition) + the async `getSiteUrl()` server read via `getCloudflareContext` (the `artwork-server.ts` pattern); set `SITE_URL` in `.dev.vars` and document the per-environment values in `docs/owner-runbook.md`
- [x] 1.3 Add the additive query-layer functions: `listStoryVersionLangs(db, storyId)` (published sibling versions) and `listIndexablePages(db, lang)` (stories with chapter numbers + updatedAt, collection hubs with createdAt); carry siblings and memberships on the cached `StoryPage` payload (no tag-contract change)
- [x] 1.4 Create `src/lib/seo/jsonld.ts`: Audiobook (name, description, inLanguage, url, author when known, readBy AI-narration disclosure, ISO 8601 duration from audio seconds, isAccessibleForFree), BreadcrumbList, WebSite + Organization; `<` scrubbing; unit tests for every builder
- [x] 1.5 Create `src/lib/seo/alternates.ts` (canonical + languages + x-default → English from siblings or the enabled list) and `src/lib/seo/crawler-policy.ts` (both ALLOW_INDEXING branches, AI-bot allows, account/admin disallows, sitemap references only when indexing opens); unit tests pin both
- [x] 1.6 Create `src/lib/player/artwork.ts`'s sibling `coverOgUrl` (`covers/<lang>/<slug>-og.jpg` convention, same validation shape, null until configured); unit tests

## 2. Pages: metadata, structured data, internal linking

- [x] 2.1 Add canonical + hreflang + Open Graph/Twitter metadata to every public `generateMetadata` (chooser, per-language home, catalog, collection hub, tale/book, episode, About, editorial-policy); root layout gains `metadataBase` and the default card
- [x] 2.2 Render the JSON-LD scripts: story pages (Audiobook + BreadcrumbList), episode pages (chapter Audiobook + BreadcrumbList), home (WebSite + Organization)
- [x] 2.3 Complete internal linking: collection-hub links and the related-stories block (same collection, published, self-excluded, capped) on tale and book pages; strings in `src/messages/en.json`
- [x] 2.4 Create `scripts/generate-og-default.ts` (Playwright screenshot of a local 1200×630 template) and commit `public/og-default.png`; metadata references the default card, per-story `coverOgUrl` result when non-null

## 3. Sitemaps and robots

- [x] 3.1 Create `src/app/[lang]/sitemap.xml/route.ts` (per-language sitemap; force-dynamic, `listIndexablePages` — the mechanism is amended from the task's `sitemap.ts`, which receives no route params in next@16; amendment recorded in design.md decision 4): home, catalog, hubs, story + episode pages, About, editorial-policy; lastmod from stories/collections timestamps; sitemap alternates for stories with siblings; beta/draft never listed
- [x] 3.2 Rewrite `src/app/robots.ts` over `crawler-policy.ts` (build-time origin constant for sitemap references); keep the build-time ALLOW_INDEXING gate semantics and the noindex posture untouched

## 4. Local verification

- [x] 4.1 Unit suites green: jsonld, alternates, crawler-policy, coverOgUrl, site-url, and the updated query-layer/vocabulary tests
- [x] 4.2 `pnpm check` green (typecheck, lint, unit, edge-runtime check, bundle-size budget)
- [x] 4.3 E2E green against `pnpm preview`: tale/episode canonical + og tags + parseable JSON-LD with the AI-narration disclosure; `/en/sitemap.xml` lists published pages (pigs, Oz + episodes, hub, static pages) and not the beta/draft fixtures; robots.txt stays disallow-all; hreflang self + x-default present; collection + related links visible; the existing `pages.spec.ts` and `player.spec.ts` still pass; device matrix unaffected

## 5. Deploy and verify

- [x] 5.1 Push and let CI deploy staging (migration 0003 applied by the deploy script); sweep `https://staging.fabaluna.com`: sitemap contents, canonical/OG/JSON-LD in served HTML, og-default.png resolves, robots posture, seeded pages sane
- [ ] 5.2 Run the manual production deploy workflow (migration applied); verify health, noindex posture, isolation, and the empty-catalog sitemap (static pages only); record evidence in `docs/spikes/`
- [ ] 5.3 Record that Search Console/Bing submission and the indexing build stay with `launch-free-mvp` (C13), including the robots/sitemap handoff
- [ ] 5.4 `openspec validate --strict` passes and all tasks are checked off
