## 0. Owner decisions (block the tasks named)

- [x] 0.1 AI crawler policy: fully open, no crawler blocked (owner 2026-12-02)
- [x] 0.2 German slug map in design Decision 1 confirmed; German static page segments `/de/impressum` and `/de/ueber-uns` confirmed (owner 2026-12-02)
- [x] 0.3 German narration wording: "Gelesen von KI-Stimmen" (owner 2026-12-02)
- [ ] 0.4 (runbook addendum written) Zone setup (runbook addendum): www → apex 301 Single Redirect; `media.fabaluna.com` custom domain on the public bucket plus a 1-year Cache Rule; repo variable `PRODUCTION_LAUNCHED` documented for 5.2 (blocks 1.4, 1.5, 1.6)

## 1. Launch blockers (before C13 5.2)

- [x] 1.1 Pipeline: the localization draft carries a target-language `story.slug`; the prompt transliterates (ä→ae, ö→oe, ü→ue, ß→ss); `--apply` uses it on first insert and never changes the slug of a published row; slug validator plus unit tests. Coordinate with `add-localize-target-manifest`, which edits the same function.
- [x] 1.2 `pnpm pipeline rename-slug <old> <new> --lang <lang>`: copies the old slug's cover objects to the new keys, updates `story_i18n.slug`, purges caches, then deletes the old covers (sequenced so the new address never points at missing images; idempotent; `--dry-run`); unit tests. Replaces the planned drizzle data migration, which would have changed slugs before the covers moved
- [ ] 1.2b Owner-gated run, staging first then production: for each pair in design Decision 1, `rename-slug` (dry-run first); verify pages, sitemap, hreflang and covers
- [x] 1.3 Localized German static page segments `/de/impressum` and `/de/ueber-uns`, with alternates, footer links and sitemap updated
- [x] 1.4 `worker.ts`: production `*.workers.dev` host answers 301 to `https://fabaluna.com` with the same path, except `/api/webhooks/*` and `/api/auth/callback/*`; unit test plus a live check of www and workers.dev after deploy
- [x] 1.5 Media host (code): CSP `img-src`/`media-src` read `CSP_MEDIA_ORIGINS` at build time (default `https://*.r2.dev`, so an unset build never blocks media); `upgrade-insecure-requests` on launch builds; podcast enclosures, sitemap images and og:image follow `PUBLIC_AUDIO_BASE_URL` unchanged
- [ ] 1.5b Owner-gated cutover (after 0.4): set `PUBLIC_AUDIO_BASE_URL=https://media.fabaluna.com` (staging then production secrets), build with `CSP_MEDIA_ORIGINS=https://media.fabaluna.com`, verify cover, audio and feed on staging first
- [x] 1.6 Responsive covers: the cover step emits a 768 WebP; `CoverImage` renders `srcset`/`sizes` (512/768/1200); `pnpm pipeline cover <slug> --lang <l> --backfill-sizes` uploads missing sizes for already published covers without touching D1; tests
- [x] 1.6b Owner-gated, BEFORE deploying the page code: run `--backfill-sizes` for every published cover (staging, then production), or phones get a 404 for the 768 entry
- [x] 1.7 Deploy guard: `deploy-production.yml` builds with `ALLOW_INDEXING=true` when `PRODUCTION_LAUNCHED` is set; a post-deploy smoke step fails if robots.txt contains `Disallow: /` while launched
- [x] 1.8 Similar stories: one query in `src/db/queries/content.ts`, ranked shared collection → origin/author → age band → nearest length, excluding self, limit 3; replaces the per-collection N+1 and the direct Drizzle read in `stories.ts`; unit and workers tests
- [x] 1.9 Home page: a stable descriptive h1 per language (messages); tonight's story under an h2; the root `/` gets its own title
- [x] 1.10 Stream rate limit: a `STREAM_LIMITER` binding per environment (separate namespaces), keyed by user id, answering 429 before the R2 read in `src/lib/stream.ts`; test
- [x] 1.11 Migration: `subscriptions_user_id_idx` and `story_collections_collection_idx`; drift check green

## 2. Architecture and reliability

- [x] 2.1 Workers-pool test that applies `drizzle/` and runs every pipeline step's SQL (source, localize, publish, …) through a real-D1 adapter for `io.d1`
- [x] 2.2 Revalidate: body schema `expire?: true` → immediate expiry (check the signature in `node_modules/next/dist/docs/`); the pipeline unpublish/takedown path sends it; tests
- [x] 2.3 Health: report stale `cron_heartbeats` (rollup and backup over 26 h, digest over 8 d) as 503 naming the job; `Cache-Control: no-store`; IP rate limit or WAF rule; the unit test and the e2e smoke test updated
- [x] 2.4 Route-level workers tests: webhook (unknown provider 404, bad signature 401, ZodError 200 rejected), stream (real `getSubscriptions`), `stories.ts` cache wrappers
- [x] 2.5 `getStoryPage` wrapped in React `cache()`; `stream.ts`, the revalidate and webhook routes use `jsonError`
- [x] 2.6 Stream applies `visibleInMarket` (defense in depth)
- [x] 2.7 `Player.tsx`: media session split into `use-media-session.ts` with no behaviour change; `src/lib/pipeline/index.ts` deleted; better-auth 1.7.29 and wrangler 4.170.0 taken (next 16.5.0 is a minor release, left for its own change); `aws4fetch` pinned to 1.0.20. The bedtime-music and resume pieces stay in `Player.tsx`: they share the one media-event effect and its refs, and splitting them without a green e2e run risks a behaviour change — left as a follow-up

## 3. SEO and LLM-friendliness

- [x] 3.1 Structured data (`src/lib/seo/jsonld.ts`):
  - Audiobook: `publisher` @id, `datePublished`/`dateModified` (per-language), `typicalAgeRange`, `genre`, `isBasedOn`, and `editor`/`contributor` Person nodes; drop the Organization `readBy`.
  - Organization: `logo` and `publishingPrinciples`.
  - (Collection and length/age hub BreadcrumbList and ItemList move to 3.9.)
  - Validated in the Rich Results test.
- [x] 3.2 Story facts: a `<dl>` near the title (minutes, ages, origin/author, reviewer); an h2 "The story" above the text (EN/DE messages)
- [x] 3.3 Crawler policy: extend the named list per design Decision 6 (all allowed, each with the disallow list); unit tests for each named agent
- [x] 3.4 `/llms.txt` generated per build (route, not a static file, so it follows `ALLOW_INDEXING` and the enabled languages); test
- [x] 3.5 Feed autodiscovery `<link rel="alternate" type="application/rss+xml">` on home and story pages
- [x] 3.6 Sitemaps: per-language `lastmod` from `story_i18n`; home and catalog `lastmod` from the newest story; a `/sitemap.xml` index referenced in robots
- [x] 3.7 Beta pages omit their own hreflang self-entry (`alternates.ts:46`), and the code comment is corrected
- [x] 3.8 Copy: catalog meta descriptions of 120–155 characters (EN/DE); story title template varies with minutes and age; book pages say "About this book"
- [x] 3.9 Length and age hubs: routes per design Decision 5, intros in messages, noindex and out of the sitemap under 3 stories, linked from the catalog and story pages; e2e

## 4. Design and UI

- [x] 4.1 Touch targets of at least 44 px: sign-in input and buttons, the account sign-in link, the LockedPanel link, episode rows (whole row is the link), the episode page book link, `Player.tsx` locked-next link, catalog filter selects; add `/en/signin`, `/en/account`, a book page, an episode page and a locked episode to `e2e/touch-and-contrast.spec.ts`
- [x] 4.2 Bedtime remap: `hover:text-neutral-900`, `hover:border-neutral-400/500`, `text-green-700`; the filled heart moves from inline `#dc2626` to a remapped class; a unit test fails on any used colour utility without a `[data-bedtime]` rule
- [x] 4.3 Resume visible: "Resume" label and "pos / total" at rest when a pending position exists (EN/DE keys); test
- [x] 4.4 On-page −15 s / +15 s secondary controls in the sleep row, keyboard-operable, clamped at the start; test
- [x] 4.5 "Gelesen von KI-Stimmen" everywhere in `de.json` (player, disclosure, home tagline, chooser, footer); `account.deleteConfirmLabel` → "Geben Sie {email} ein"
- [x] 4.6 Copy truthfulness: "A new bedtime story every night" → a nightly-pick wording (EN/DE); the terms text states the real free rule and links `/refund` properly
- [x] 4.7 "Reviewed by {name}" in the story meta line under the title
- [x] 4.8 Inner `<main>` → `<div>` on the sign-in and account pages; localized `aria-label`s (breadcrumb, header nav "Main"); the player error uses the error colour
- [x] 4.9 Language switcher keeps the current story (or section) when a published translation exists, otherwise goes to the language home

## 5. Security hardening

- [x] 5.1 Turnstile: with a non-test secret, a missing hostname fails closed; test
- [x] 5.2 Webhook: reject a `Content-Length` over 256 KB and read the body with a cap (reuse `readBodyCapped`); test
- [x] 5.3 Favorites and progress: ids must exist and be published; `DATA_LIMITER` per user; tests
- [x] 5.4 Account deletion requires a sign-in within 15 minutes (403 `reauth_required`), and the UI offers a fresh link back to the account page; tests and e2e
- [x] 5.5 `poweredByHeader: false`; `Cross-Origin-Opener-Policy: same-origin` on all responses; header tests
- [ ] 5.6 Owner: set `EMAIL_UNSUBSCRIBE_SECRET` in staging and production (runbook); after Paddle and Google move to the apex, `workers_dev: false` (runbook follow-up)

## 6. Verification and close-out

- [x] 6.1 `pnpm check`, vitest, workers suites and e2e (including the touch and contrast suite) all green
- [ ] 6.2 Staging deploy; live checks: www/workers.dev redirects, media host caching headers, cover sizes, robots groups, `/llms.txt`, DE slugs in the sitemap, Rich Results test on one story
- [ ] 6.3 Production deploy (still dark) before C13 5.2; status entry in `docs/status-log.md`; `docs/implementation-plan.md` §9.2 mapping updated
