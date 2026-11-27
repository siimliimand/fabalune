## Why

Stage 0 proved the platform end to end, but it runs on a minimal placeholder content schema: five content tables, seed-only rows, no cast, no collections, no per-language editorial fields beyond the basics. Every Stage 1 change — the production pipeline, the story pages, the player — reads and writes the full model, so the schema, its typed query layer and a representative seed must land first.

## What Changes

- Migration 0002 completes the content tables of the site-plan sketch (§6.2): per-language editorial fields (`seo_title`, `seo_desc`, `text_version`), chapter script/est-minutes columns, and the new `voices`, `story_cast`, `collections`, `story_collections` tables, plus the indexes the catalog queries need.
- A typed query layer becomes the single read surface for content: story by language and slug, catalog with type/collection/length/age filters, book with ordered episodes, collections with their stories, cast lookup per story and language.
- The seed script grows to the full model: the demo stories gain collections, voices and per-story cast, so every later change has realistic data.
- Spike carry-forwards land here: one shared ULID helper replaces the three in-repo generators, and `audio_assets.r2_key` shape is validated at the write boundary (the stream redirect builds its Location from it).
- No public UI, routes or permission changes; the migration is additive and existing rows keep working.

## Capabilities

### New Capabilities

None — everything lands in existing capabilities.

### Modified Capabilities

- `content-catalog`: ADDS a Collections requirement. The existing specs already assume collections exist (catalog filter, collection hub pages in `seo-discovery`), but no requirement defines the grouping itself: that stories can be grouped into a collection carrying a stable slug and a per-language display name, with membership recorded per story.

## Impact

- Code: `src/db/schema/content.ts` (new tables and columns), a new query-layer module under `src/db/`, `scripts/seed.ts`, new drizzle migration; the ULID helper consolidates `src/lib/billing/process.ts`, `scripts/seed.ts` and `e2e/revalidate.spec.ts`; the stream route picks up the `r2_key` validation helper.
- Data: migration 0002 applies to local, staging and production D1 (additive only); staging is re-seeded with the full-model seed.
- No new dependencies, no API or auth changes.
