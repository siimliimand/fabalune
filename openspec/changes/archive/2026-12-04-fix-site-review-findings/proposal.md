## Why

A five-area review on 2026-12-02 (SEO, LLM-friendliness, design/UI, security, architecture) checked the code and the live hosts. It found defects that break binding requirements: German pages use English slugs, story pages have no "similar stories" links, the paid stream has no rate limit, and touch targets and bedtime colours fail outside the tested pages. It also found launch risks that get expensive once the site is indexed (task 5.2): duplicate hosts answer 200, covers are served from rate-limited `r2.dev`, and a workflow deploy re-darkens a launched site. The rest are gaps in parent-facing trust and discoverability. Most of this has to land before 5.2, because slugs and hosts cannot change cheaply after indexing.

## What Changes

**Launch blockers (before C13 5.2)**

- German (and every non-origin) language version gets a slug in its own language. The localize step writes it, and the existing German rows are migrated before any address is indexed.
- One canonical host: `www.fabaluna.com` and the production `workers.dev` host answer with a permanent redirect to `https://fabaluna.com`. The exceptions are the Paddle webhook and the OAuth callback paths, until those destinations move.
- Covers and free audio are served from a media host on the zone (`media.fabaluna.com`) with long immutable caching. Covers get responsive sizes (512/768/1200). The CSP is narrowed from `https://*.r2.dev` to the exact host.
- A launched production cannot be re-darkened by the "Deploy production" workflow. A CI smoke check fails if production robots.txt disallows everything after launch.
- "Similar stories" falls back to stories with the same origin, age band or length when a story shares no collection.
- The language home page gets a stable, descriptive page heading; tonight's story becomes a secondary heading. The root page gets its own title.

**SEO / LLM-friendliness**

- Story structured data adds publisher, publication and modification dates, typical age range, the work it is based on, genre, and the human editor and reviewer. Narration is no longer typed as an Organization reader. The organization data adds a logo and `publishingPrinciples` (the editorial policy).
- A plain-text "story facts" block on each story page: minutes, ages, origin/author, the human reviewer and language. The story text sits under its own heading.
- The robots policy names every AI search, retrieval and training crawler explicitly. All are allowed, each with the disallow list; no crawler is blocked (owner decision 2026-12-02).
- `/llms.txt` gives a plain-text guide to the site.
- Feed autodiscovery links, per-language sitemap `lastmod`, `lastmod` on home and catalog pages, and a `/sitemap.xml` index.
- Hub pages by length and age (e.g. "Stories under 5 minutes", "Ages 3–5"), with an ItemList and a human-written intro. They are not indexed when empty.
- Beta pages no longer list themselves in hreflang. The catalog meta descriptions and story titles get richer.

**Design / UI**

- Touch targets of at least 44 px on sign-in, account, the locked panel, episode rows, the book link, the player's locked-next link and the catalog filters. The e2e touch suite covers those pages.
- Bedtime remap gaps closed: heart hover, card and player hover borders, "Saved." text, and the filled-heart colour. A test fails when a colour utility is used without a bedtime remap.
- Resume is visible ("Resume" and "4:12 / 12:00" at rest), and there are on-page −15 s / +15 s controls.
- One narration wording per language (German needs a choice). Copy that overpromises or contradicts the free rule is fixed. The reviewer is named under the title.
- No nested `<main>`. ARIA labels are localized. Player errors use the error colour. The language switcher keeps the current story when a translation exists. Book pages say "About this book".

**Security**

- A per-user rate limit on paid stream requests. This is a baseline requirement that predates C15; add it before checkout opens.
- Turnstile fails closed when the hostname is missing under a real secret. The webhook body has a size cap. `/api/health` is `no-store` and rate-limited. It keeps the build id, because the deploy smoke test checks it.
- Favorites and progress accept only existing story and chapter ids and are rate-limited per user.
- A dedicated unsubscribe secret is set in staging and production.
- Account deletion requires a recent sign-in.
- `poweredByHeader: false`, COOP `same-origin`, and `upgrade-insecure-requests`.

**Architecture**

- The pipeline's raw SQL runs in a test against the real migrations.
- An index on `subscriptions.user_id` and one on the collection side of `story_collections`.
- Revalidation can expire pages immediately, for takedowns.
- Health reports stale scheduled jobs.
- Route-level tests for the webhook, stream and story read paths.
- `stories.ts` reads move into the query layer; related stories come from one query. `getStoryPage` is wrapped in `cache()`. All JSON errors go through `jsonError`.
- The stream checks market visibility. Player hooks are split out, dead code removed, and dependency patches taken.

**Not in this change**

- **Billing ownership through `custom_data`.** `add-subscription-checkout` task 1.2 already creates the transaction on the server with `custom_data: { userId }`. The `past_due` cap is flagged in that change too.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `seo-discovery`:
  - MODIFIED: Structured data, Crawler policy and Internal linking (similar-story fallback).
  - ADDED: Single canonical host, Site guide for AI assistants, Story facts, and Feed autodiscovery.
- `content-catalog`:
  - MODIFIED: Home page (a stable descriptive heading).
  - ADDED: Length and age hubs.
- `player`:
  - MODIFIED: Resume (the resume point is visible before playback) and Accessible player controls (on-page skip back/forward).
- `platform-foundation`:
  - MODIFIED: On-demand revalidation (immediate expiry), Health endpoint (stale scheduled jobs, not cacheable) and Indexing blocked until launch (a launched production stays indexable whatever deploys it).
- `editorial-format`:
  - ADDED: Consistent narration statement and Reviewer named near the title.
- `accounts`:
  - MODIFIED: Account deletion (requires a recent sign-in).

These existing requirements are implemented here without changing them:

- `localization`: localized slugs.
- `audio-delivery`: rate limiting.
- `accessibility`: touch target size.
- `player`: bedtime mode.
- `privacy-security`: security headers.

## Impact

- **Code:**
  - `src/lib/seo/**`, `src/app/[lang]/(site)/**`, `src/components/{story,player,layout}/**`
  - `src/app/globals.css`, `src/messages/*.json`
  - `src/lib/{stream,stories,auth/turnstile}.ts`
  - `src/app/api/{health,webhooks,admin/revalidate,favorites,progress,account/delete}`
  - `next.config.ts`, `public/llms.txt`
- **Pipeline:** `pipeline/steps/localize.ts` adds a slug field to the localization draft. Coordinate with the in-flight `add-localize-target-manifest`, which edits the same function.
- **Data:**
  - Migration 1: the two indexes.
  - Migration 2: a one-off rewrite of the existing non-English slugs. This is safe only before 5.2. After 5.2, slug changes need redirects, which this change does not build.
- **Config:**
  - `wrangler.jsonc`: a `STREAM_LIMITER` and a `DATA_LIMITER` binding per environment; `workers_dev` stays on until the webhook and callback move.
  - Cloudflare zone: redirect rules for www and workers.dev, and the `media.fabaluna.com` custom domain on the public bucket. These are owner or dashboard steps.
  - `.github/workflows/deploy-production.yml`.
- **Owner decisions (resolved 2026-12-02):**
  1. AI crawlers: fully open, none blocked.
  2. German narration wording: "Gelesen von KI-Stimmen".
  3. German static pages move to `/de/impressum` and `/de/ueber-uns`.
  4. German slug list confirmed (design Decision 1).
- **Stage discipline:** no Stage 2 product scope. The stream rate limit hardens an existing endpoint, and the hubs use the collections and catalog data Stage 1 already has.
