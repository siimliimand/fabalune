# add-seo-base — staging and production verification

Evidence for `openspec/changes/add-seo-base/` tasks 5.1–5.3, recorded 2026-11-27.

## Local

Numbers from the mid-implementation run at commit `266c7b5`, re-run in full on
2026-11-27 at the final state of the change (the committed suites are the
source of truth; the close-out commits touch only docs/tasks — the code is
identical, and biome counts one more file today, the spike doc itself).

- `pnpm check` green: typecheck, biome (201 files then, 202 at the re-run),
  unit suites **262/262**
  (34 new: jsonld builders/duration/scrubbing, alternates + x-default,
  crawler-policy both branches, coverUrl/coverOgUrl, site-url, sitemap
  assembly/escaping), Workers-runtime suites **58/58** (7 new: sibling
  clusters, indexable pages, hub lastmod, disabled-language exclusion),
  edge-runtime check, bundle 1965.71 KiB gzip of the 7 MiB budget
  (re-measured on the fresh final-state build; the 1983.49 KiB first
  recorded here was the add-audio-player figure carried over by mistake).
- E2E (`pnpm test:e2e`): **58/58**, including the new `e2e/seo.spec.ts`
  (12 tests: canonical + hreflang self/x-default, default-card og:image,
  Audiobook with the `readBy` AI disclosure + null-author behaviour, Oz
  `author: L. Frank Baum`, chapter `partOf`, `isAccessibleForFree` per
  chapter, home WebSite/Organization, sitemap contents/exclusions/404 for
  disabled languages, robots disallow-all with no sitemap line, og-default
  served, collection + related links, static-page metadata). The existing
  `pages.spec.ts` and `player.spec.ts` still pass.
- Device matrix: **114 passed, 2 skipped** — the skips are the known
  Chromium-scoped gestureless autoplay pair (physical counterpart in
  owner-runbook Phase 5, confirmed there on 2026-11-27).

## Mechanism amendment (design.md decision 4)

The task text named `src/app/[lang]/sitemap.ts`, but a single sitemap
metadata handler receives **no route parameters** (next@16's
metadata-route loader calls the default export bare), so it cannot know its
language. The same contract lives in `src/app/[lang]/sitemap.xml/route.ts`
(same addresses, force-dynamic, per-request D1 read), with the XML assembly
in the pure `src/lib/seo/sitemap-xml.ts`. Recorded in design.md; tasks.md
3.1 updated.

## Staging (`https://staging.fabaluna.com`, deploy green, commit `266c7b5`)

Migration `0002_known_omega_flight.sql` (`stories.original_author`, additive)
applied by the deploy script; staging re-seeded (3 collections — the new
"Bedtime favourites" hub joins Grimm and Oz; authors backfilled).

- Health: `{"status":"ok","ok":true,"buildVersion":"2-NBdpGqUVetE76FVuLce","dbReachable":true}`.
- `SITE_URL` secret set to `https://staging.fabaluna.com` (`wrangler secret
  put SITE_URL --env staging`), documented in `docs/owner-runbook.md`.
- `/en/sitemap.xml`: 200 `application/xml`, every `<loc>` at the staging
  origin; home/catalog/hubs (3)/stories/episodes/static pages listed with
  `lastmod`; **zero** `seed-beta-tale`/`seed-draft-story` occurrences;
  `/de/sitemap.xml` → 404.
- Tale page HTML: canonical `https://staging.fabaluna.com/en/stories/seed-the-three-little-pigs`;
  hreflang `en` + `x-default` (Next 16 serializes the attribute camelCase as
  `hrefLang` — HTML parsers treat it case-insensitively); `og:url` mirrors
  the canonical; `og:image` = the default card (the R2 existence check:
  no cover object exists yet — the spec's "No cover produced yet" scenario);
  `twitter:card summary_large_image`; JSON-LD Audiobook with
  `"readBy":{"@type":"Organization","name":"Fabaluna AI voices"}` and a
  BreadcrumbList, both absolute.
- Oz book: `"author":{"@type":"Person","name":"L. Frank Baum"}`,
  `isAccessibleForFree: false` (1 of 3 chapters free); episode 1 emits the
  chapter Audiobook `partOf` the book and `isAccessibleForFree: true`.
- Pigs page: collection-hub links (Grimm + Bedtime favourites) and the
  related-stories block ("More stories like this" → The Sleepy Train).
- `robots.txt`: `User-Agent: *` / `Disallow: /`, **no** `Sitemap:` line (the
  pre-launch posture — sitemap references appear only in the launch build).
- `og-default.png` 200 `image/png`; beta page unchanged (200 +
  `x-robots-tag: noindex, nofollow`).
- Playback gates unchanged: free asset 302 → `audio/mpeg`, paid 401.

## Production (`https://fabaluna.com`, manual workflow run 46016133184 green)

- Health: `{"status":"ok","ok":true,"buildVersion":"S4Q9Xr6gh1ApahyDhwQUy","dbReachable":true}`.
- Migration applied by the workflow; remote D1 re-verified:
  `stories = 0`, `subscriptions = 0` (isolation intact).
- Empty catalog by design: `/en/sitemap.xml` lists EXACTLY the four static
  pages (`/en`, `/en/stories`, `/en/about`, `/en/editorial-policy`) at the
  production origin, zero `seed-` slugs; `/de/sitemap.xml` 404.
- `robots.txt` disallow-all, no sitemap; `og-default.png` 200; unknown story
  404 + `x-robots-tag: noindex, nofollow`.
- `SITE_URL` secret set to `https://fabaluna.com` (the code's fail-safe
  constant is the same value, so behaviour is identical with or without it).

## Handoff (task 5.3) — deferred to `launch-free-mvp` (C13)

- **Search Console / Bing Webmaster registration and URL submission** are
  NOT part of this change — the site is deliberately `noindex` until launch.
- The indexing build: C13 sets `ALLOW_INDEXING=true` for the production
  build only. That flips `robots.txt` over `crawler-policy.ts`'s allow
  branch — `allow /` with `/dev`, `/api`, `/signin`, `/account`, `/admin`
  disallowed, explicit allows for GPTBot/ClaudeBot/PerplexityBot/
  Google-Extended — and emits the `Sitemap:` references for every enabled
  language (`https://fabaluna.com/<lang>/sitemap.xml`, build-time constant
  origin). Those are exactly the URLs to submit in Search Console/Bing.
- No other handoff work: sitemaps are force-dynamic (always current at crawl
  time), the pipeline's publish step needs no sitemap invalidation, and the
  OG card + JSON-LD are already live.
