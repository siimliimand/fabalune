## Context

Stage 0 is archived: the platform runs on staging and production, but migration 0001 carries only a minimal content subset (`stories`, `story_i18n`, `chapters`, `chapter_i18n`, `audio_assets`), explicitly marked as the stand-in for this change. The site-plan sketch (`docs/new-site-plan.md` §6.2) is the agreed target, and `docs/implementation-plan.md` assigns it to migration 0002 (`add-content-model`): full content columns, `voices`, `story_cast`, `collections`, indexes. Two later Stage 1 changes consume the result directly: `add-pipeline-cli` writes scripts, audio provenance and publications through this schema, and `add-story-pages` renders from this change's query layer.

Constraints:

- One developer; D1 has no interactive transactions (multi-statement writes use `db.batch()`).
- Migration 0001 never gets edited; 0002 is additive so existing rows (and the running Workers) keep working.
- The behaviour is already fixed by the specs: `content-catalog` (sources, types, states, restrictions, age guidance), `localization` (per-language slugs, review states), `audio-narration` (cast, provenance, timings). This change stores and reads that data; it adds no new user-visible behaviour except the Collections requirement (see the delta).
- Seed rows and their R2 keys are load-bearing for the e2e suite and the device-test fixtures; renaming keys or slugs breaks them.

## Goals / Non-Goals

**Goals:**

- Migration 0002: the full content schema of the §6.2 sketch, plus the storage the content-catalog requirements need that the sketch omits (market restrictions, the fresh-retellings similarity flag), and the indexes the catalog queries need.
- A typed, server-only query layer as the single read surface for content (story, book, catalog, collections, cast).
- The seed script grown to the full model: collections, voices, per-story cast, SEO fields, restrictions demo.
- Spike carry-forwards: one shared ULID helper; `audio_assets.r2_key` shape validated at the write boundary and at the stream read.

**Non-Goals:**

- No public pages, routes, or UI (that is `add-story-pages`); no pipeline CLI (`add-pipeline-cli`); no publish workflow.
- No `favorites`, `progress`, `listen_events`, `plans`, `audit_log` — those belong to migrations 0003–0007 and their changes.
- No localization sheets or language demand tables (migration 0006).
- No foreign keys (unchanged from 0001: relationships enforced in application code).

## Decisions

### 1. One additive migration

0002 only adds tables, columns and indexes. Existing columns keep their meaning; new columns on existing tables are nullable or carry defaults, so the currently deployed Workers keep working against the migrated database and rollback is just redeploying the previous version.

_Alternative:_ rebuilding tables. Rejected — applied migrations are never edited, and a rebuild risks the seed and fixture rows the e2e suite depends on.

### 2. Status vocabularies stay TEXT in the database but become canonical TypeScript unions

The query layer defines the published vocabulary: story language versions are `draft | beta | published` (content-catalog names these states; "beta" carries the noindex/beta-label behaviour of the localization spec), chapters follow their story version, audio assets are `pending | generating | qa | ready | error`. Visitor-facing queries only ever see `published`; `draft` and `beta` are reachable only through explicit include-unpublished flags for the pipeline and admin work.

_Alternative:_ SQLite CHECK constraints. Rejected: each vocabulary change would need a table rebuild migration; the application-level unions give the same safety with cheaper evolution. The 0001 header already documents this convention.

### 3. New tables (names and keys)

- `collections(id, created_at)` and `collection_i18n(collection_id, lang, slug, name)` with `UNIQUE(lang, slug)` — the same per-language slug pattern as `story_i18n`, so German hubs can later use German slugs without a migration.
- `story_collections(story_id, collection_id)`, composite primary key — a story may sit in several collections (a Grimm tale is in "Brothers Grimm" and a bedtime anthology).
- `voices(id, provider, provider_voice_id, lang, display_name, settings_json)` with `UNIQUE(provider, provider_voice_id)` — a voice belongs to one provider; `lang` scopes the language it speaks and `settings_json` carries stability/settings so cast consistency (audio-narration) is reproducible.
- `story_cast(story_id, lang, character, voice_id)`, composite primary key `(story_id, lang, character)` — the cast is per story and language, exactly as audio-narration requires.
- `story_restrictions(story_id, lang, restricted_until)`, composite primary key — storage for the content-catalog per-market restriction that the §6.2 sketch omits; the query layer excludes stories restricted for the requested language until that date.

_Alternative:_ restriction flags as JSON on `stories`. Rejected: per-language date rows are queryable and indexable, and a story can be restricted in several markets with different end dates.

### 4. New columns on existing tables (all nullable or defaulted)

- `story_i18n`: `seo_title`, `seo_desc` (nullable — fall back to title/summary until the SEO change needs them).
- `chapter_i18n`: `script_json` (nullable TEXT — the audio-narration speaker script), `est_minutes` (nullable INT — catalog length filter), `text_version` (NOT NULL DEFAULT 1 — bumped when the text changes, so the pipeline can key audio and caches to a text revision), `similarity_flag` (NOT NULL DEFAULT 0) and `similarity_note` (nullable TEXT — the fresh-retellings flag; the pipeline sets it, nothing publishes a flagged chapter).
- `audio_assets`: `lufs` (nullable REAL), `provider`, `model` (nullable TEXT), `timings_json` (nullable TEXT), `cost_micros_usd` (nullable INTEGER) — the audio-narration provenance record. Money is stored as integer micro-dollars, never as float. The sketch named this column `cost_usd`; the integer deviation is deliberate.
- New unique indexes: `audio_assets(chapter_i18n_id, version)` and `audio_assets(r2_key)`; catalog indexes `story_i18n(lang, status)` and `chapters(story_id)` exists already via the unique constraint prefix.

### 5. Query layer: one server-only module, SQL does the filtering

`src/db/queries/content.ts` exports typed functions: story by language and slug, a story with its ordered episodes and free/paid boundary, catalog listing filtered by type, collection, age range and length bucket (from `est_minutes`: under 6 minutes, 6–10, over 10 — tales of 900–1,400 words sit in the middle bucket at reading pace), collections with their published stories, cast lookup. Publication states, market restrictions and the free-chapters boundary are applied in SQL, not in JavaScript, so one D1 round trip serves a page.

_Alternative:_ thin select-all helpers filtered in JS. Rejected: D1 round trips are the latency budget on Workers, and the filters are exactly the catalog filters of the site plan.

_Alternative:_ Next.js `cache()`/tag wiring now. Deferred to `add-story-pages`, which owns the pages and their revalidation tags.

### 6. One ULID helper for the whole repository

`src/lib/ulid.ts` (Crockford base32, 26 chars, `crypto.getRandomValues`) replaces the three in-repo generators (`src/lib/billing/process.ts`, `scripts/seed.ts`, `e2e/revalidate.spec.ts`). Node ≥ 18 and Workers both ship web crypto, so one file serves worker, seed and e2e.

_Alternative:_ the `ulid` package. Rejected: zero-dependency preference, and the format is already the repo standard.

### 7. `r2_key` shape validated by one shared schema, on write and on read

A Zod schema in `src/lib/audio/r2-key.ts` pins the key shape: `<lang>/<story-slug>/<file>` segments, lowercase language prefix, no `..`, no leading or trailing slash, `.mp3`/`.wav` extension. The seed validates every key it writes (today's only writer); the pipeline adopts the same schema in `add-pipeline-cli`; and the stream route validates before it builds the redirect Location, so a corrupt key can never turn into a cross-origin redirect.

_Alternative:_ a database CHECK constraint. Rejected: same evolution cost as decision 2, and the read-side check in the stream route is the security-relevant one anyway.

### 8. Seed grows in place, keeping its idempotent shape

Same fixed-ULID, delete-then-insert, converge-on-rerun structure. The three demo stories gain: a "Brothers Grimm" and an "Oz series" collection (with per-language rows), four to six `voices` (provider `seed`), cast rows for both seed stories, SEO fields, `est_minutes`, `text_version 1`, and one restriction demo row (the draft story restricted in `de` until 2027) so the restriction filter has a test fixture. R2 keys and uploads stay unchanged so the e2e suite and device fixtures keep working.

### 9. The Collections requirement lands in `content-catalog`

Hub pages and catalog filters already reference collections (`seo-discovery`, site plan §6.3), but no requirement defines the grouping itself. The delta ADDS one Collections requirement to `content-catalog`; no other capability changes, because this change alters no existing behaviour.

## Risks / Trade-offs

- [A broken 0002 migrates straight into staging via CI] → additive-only SQL reviewed by hand, applied locally first, then exercised by the full Vitest + Playwright suites against the migrated local database before the push; staging re-seeded and health-checked after.
- [Pages start bypassing the query layer with raw drizzle calls] → stated rule and review discipline; `add-story-pages` tasks will name the query functions to consume. Accepted: no mechanical enforcement in this change.
- [Nullable SEO and script columns let incomplete data look publishable] → publication readiness stays a query-layer concern (only `published` rows are served); the pipeline change owns the not-null transitions when it starts enforcing editorial completeness.
- [Cost micro-dollars diverge from the sketch's `cost_usd` name] → recorded in decision 4 and in the schema comment; a one-line rename later is cheaper than floats in money.
- [Collection slugs localized now, hub routes arrive later] → slugs are stable data; if `add-story-pages` needs a different route shape, only the route changes, not the data.

## Migration Plan

1. Generate 0002 with `drizzle-kit generate`, review the SQL by hand, commit.
2. Apply locally, re-run the seed, run `pnpm check` and the Playwright suite against the migrated local database.
3. Push: CI applies 0002 to staging before deploying, then the staging seed runs with `--staging`; verify health, the dev stream-test page and playback on staging.
4. Deploy production with the manual workflow (its migrate step applies 0002); verify health and isolation again. Production carries no seed data by design.
5. Rollback at any point: redeploy the previous Worker version; the additive schema is compatible with both.

## Open Questions

None blocking. Length-bucket thresholds (decision 5) are a starting point and can be tuned when the catalog pages land, without a migration.
