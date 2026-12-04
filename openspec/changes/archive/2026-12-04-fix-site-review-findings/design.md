## Context

The 2026-12-02 review ran five read-only reviewers over the code and the live hosts (fabaluna.com, www, workers.dev, staging). The coordinator re-verified the key claims:

- `localize.ts:317-321` writes `manifest.storySlug`, the English slug, for every language.
- The live DE sitemap lists `/de/geschichten/cinderella` and similar English slugs.
- The cover `…r2.dev/covers/en/hansel-and-gretel-1200.webp` is 374 254 bytes and is served with no `Cache-Control`.
- `www.fabaluna.com/en` answers 200.
- `crawler-policy.ts:24` names 4 bots.
- `/llms.txt` returns 404.
- `turnstile.ts:137-145` skips the hostname check when the hostname is absent.
- The webhook route reads `request.text()` with no cap.
- `wrangler.jsonc` has no stream limiter.
- `x-powered-by: Next.js` is sent live.
- `subscriptions.user_id` has no index.
- The revalidate route always uses `revalidateTag(tag, "max")`.
- `FavoriteToggle.tsx:99,113,129` uses colours outside the bedtime remap.
- Nested `<main>` on the sign-in and account pages.
- `aria-label="Breadcrumb"` is hard-coded.
- German narration wording: player and disclosure say "Gelesen mit KI-Stimmen", the home tagline says "mit KI-Stimmen gesprochen", and the chooser says "vorgelesen".

Production is dark until C13 5.2. Only `hansel-and-gretel` is published, along with the launch-catalog tales in progress. Nothing is indexed yet, so slugs and hosts can still change without redirects.

## Goals / Non-Goals

**Goals:** close every verified finding; land the launch blockers (§1 of tasks) before 5.2; keep `pnpm check`, workers suites and e2e green.

**Non-Goals:**

- No slug-redirect machinery. Slugs are rewritten once, before indexing, which the "stable slugs" rule allows.
- No billing ownership work; `add-subscription-checkout` covers it.
- No Stage 2 scope.
- No markdown story alternates or `llms-full.txt`. That is an exposure decision, deferred.
- No change to cover placement. The cover stays above the player by owner decision.

## Decisions

1. **Localized slugs come from the localization draft.**
   - AMENDED 2026-12-04 (owner): the slug MAP below is superseded by the "identical-slug house rule" — German versions keep the English (origin) slug, so an address never changes after publication. Only `alice-in-wonderland` → `alice-im-wunderland` was ever renamed (before launch). The pipeline still DRAFTS a target-language slug (task 1.1) and the editor may keep or override it in the apply surface — the identical-slug overrides happened exactly there. Renames post-launch are out of scope here (no redirect machinery); `rename-slug` remains the tool for a correction should one ever be needed. A follow-up change will MODIFY the `localization` slug requirement so identical slugs across languages are allowed.
   - The draft gets a `story.slug` field. The localize prompt asks for an ASCII, transliterated slug in the target language (ä→ae, ö→oe, ü→ue, ß→ss), and the existing slug validator checks it.
   - `--apply` uses it on first insert. It never changes the slug of a published row, so the stable-slug rule holds.
   - Existing rows are renamed with `pnpm pipeline rename-slug` (not a drizzle migration, which would run on deploy and change slugs before the covers have moved), using the owner-confirmed map, e.g. `cinderella→aschenputtel`, `frog-prince→der-froschkoenig`, `hansel-and-gretel→haensel-und-gretel`, `mother-holle→frau-holle`, `snow-white→schneewittchen`, `little-red-riding-hood→rotkaeppchen`, `bremen-town-musicians→die-bremer-stadtmusikanten`, `snow-white-and-rose-red→schneeweisschen-und-rosenrot`.
   - The cover R2 keys contain the slug (story-cover spec). The migration task re-keys the `de` covers, or the cover step re-publishes them.
   - _Alternative considered:_ a redirect table plus a 301 from the old slugs. Rejected because nothing is indexed yet, so the table would be dead weight.

2. **Canonical host at the zone, not in the Worker.**
   - Cloudflare Single Redirect rules send `www.fabaluna.com/*` → `https://fabaluna.com/$1` (301).
   - workers.dev is outside the zone, so `worker.ts` adds a host check: on `*.workers.dev` in production, 301 to `fabaluna.com`, except `/api/webhooks/*` and `/api/auth/callback/*`.
   - `workers_dev: false` becomes an owner follow-up once Paddle and Google point at the apex.

3. **Media host.**
   - Attach `media.fabaluna.com` as a custom domain on the public bucket. That is a dashboard step, and it enables zone caching and the WAF.
   - Add a Cache Rule with an edge TTL of 1 year for `/covers/*` and `/audio/*`. The keys are content-addressed or slug-and-size keyed, so they are immutable.
   - Switch the public base URL env var. The CSP `img-src`/`media-src` pins that host.
   - The cover step emits 512 and 768 widths. `CoverImage` renders `srcset`/`sizes` and the preload uses `imagesrcset`.
   - _Alternative considered:_ proxying through the Worker. Rejected because it costs CPU on every request when the CDN can do it.

4. **Similar stories.** One query in `queries/content.ts`:
   - First, published stories that share a collection.
   - Then the same `original_author`/origin.
   - Then the same age band.
   - Then the nearest length.
   - The story itself is excluded and the result is limited to 3.

   This replaces the per-collection N+1 in `relatedStories`.

5. **Length and age hubs** are computed views, not stored collections:
   - `/{lang}/{stories-segment}/{length-slug}` for under 5, 5–10 and over 10 minutes, using the existing `length-buckets.ts`.
   - Age-band slugs come from age guidance.
   - The intro text comes from the messages files, so it is human-written and reviewed.
   - An empty hub (fewer than 3 stories) renders `noindex` and stays out of the sitemap.
   - Localized segments follow decision E.

6. **Crawler policy: fully open (owner decision 2026-12-02, no crawler blocked).**
   - The named AI list grows from 4 to cover search, retrieval and training agents: GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User, Google-Extended, Applebot-Extended, CCBot, Bytespider and meta-externalagent.
   - Each group is allowed and repeats the disallow list, because a named group replaces the wildcard.
   - Naming a crawler documents that it was considered, and keeps it from losing the disallow list if a future edit narrows `*`.

7. **Structured data.**
   - Keep `Audiobook`.
   - Add `publisher` (the Organization with its stable `@id`), `datePublished`/`dateModified`, `typicalAgeRange` and a `PeopleAudience`, `genre`, `isBasedOn` (the source work and its author), and `editor` / `contributor` Person nodes for the editor and the reviewer.
   - `readBy` stays, typed as a `Person` (schema.org's expected type; an Organization draws a validator warning) named "Fabaluna AI voices". The localized sentence "Narrated by AI voices." is appended to the description, so the disclosure is in the node's text as well.
   - The Organization node gains `@id`, `logo` and `publishingPrinciples` (the editorial policy).
   - Dates come from the language version (`story_i18n.published_at` / `updated_at`, added in 3.6), falling back to the master story's dates when null.

8. **Launch-state guard.** A repository variable `PRODUCTION_LAUNCHED`, set by the owner at 5.2, makes the deploy workflow build with `ALLOW_INDEXING=true`. A post-deploy smoke step curls `/robots.txt` and fails on `Disallow: /` when the variable is set. The laptop path is unchanged.

9. **Rate limiting.** Use Workers rate-limit bindings keyed by user id:
   - `STREAM_LIMITER` (about 120 requests per 60 s) for paid stream requests.
   - `DATA_LIMITER` (about 60 per 60 s) for favorites and progress.
   - Production and staging get separate namespaces, following the AUTH/LISTEN pattern.
   - Health gets an IP-keyed limit through the existing LISTEN-style pattern or a WAF rule; whichever is cheaper is chosen at implementation.

10. **Recent sign-in for deletion.** The delete endpoint requires `session.createdAt` within 15 minutes. Otherwise it answers 403 `reauth_required`, and the account UI sends a fresh magic link with the callback back to the account page.

11. **Revalidation expiry.** The body schema gains `expire?: true`, mapped to `revalidateTag(tag, { expire: 0 })`. The pipeline's unpublish and takedown path sends it. Before implementing, check the exact signature in `node_modules/next/dist/docs/`, since this Next version changed the API.

12. **Pipeline SQL against real migrations.** A workers-pool test applies `drizzle/` and executes each step's SQL through a D1 adapter that satisfies the pipeline `io.d1` interface. `tests/workers/migrations.test.ts` is the pattern.

13. **Bedtime remap guard.** A unit test scans `src/**/*.tsx` for `(hover:)?(text|border|bg)-(neutral|green|red)-\d+` and fails when a class used has no `[data-bedtime]` rule in `globals.css`.

## Risks / Trade-offs

- **Slug migration breaks the cover and audio keys or the pipeline state.** Mitigation: run on staging first, then re-run `publish` verification for each DE title. The pipeline manifests store ids, not slugs, so check the manifest paths that use the slug (`work/<slug>`). These remain keyed by the origin slug, which is intended.
- **The workers.dev redirect breaks the Paddle webhook or Google callback.** Mitigation: an explicit path exemption, plus e2e checks of both paths on the workers.dev host.
- **The fully open policy lets training scrapers copy the retold text.** Accepted by the owner (2026-12-02) in favour of maximum presence in AI answers and datasets. Revisit if copies appear on competing sites.
- **Recent-sign-in friction for deletion.** Mitigation: it applies only to a destructive action and needs one extra email.
- **Hub pages could be judged thin.** Mitigation: a human intro, a minimum of 3 stories, and `noindex` otherwise.

## Migration Plan

1. Run the §1 launch blockers on staging. Migrate the slugs on staging, verify, then apply the same migration to production before 5.2.
2. The owner sets up the zone redirect rules and the media custom domain (runbook addendum). Deploy the code that switches the media base URL afterwards.
3. Apply the index migration with the next deploy. It is additive.
4. Rollback: each group is an independent commit. The slug migration has a reverse map in the same file, as comments, for manual rollback before indexing.

## Resolved Questions (owner, 2026-12-02)

1. **AI crawlers:** fully open, no crawler blocked.
2. **German narration wording:** "Gelesen von KI-Stimmen" everywhere.
3. **German static page segments:** localized before indexing: `/de/impressum` and `/de/ueber-uns`.
4. **German slug map:** confirmed as listed in Decision 1.
