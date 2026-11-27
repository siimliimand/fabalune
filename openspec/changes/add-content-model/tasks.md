## 1. Shared helpers (spike carry-forwards)

- [x] 1.1 Create `src/lib/ulid.ts` (Crockford base32, 26 characters, `crypto.getRandomValues`) with unit tests for format, charset and uniqueness; refactor `src/lib/billing/process.ts`, `scripts/seed.ts` and `e2e/revalidate.spec.ts` to import it and delete the three local generators
- [x] 1.2 Create `src/lib/audio/r2-key.ts`: a Zod schema pinning the `audio_assets.r2_key` shape (lowercase language prefix, slug segments, no `..`, no leading/trailing slash, `.mp3`/`.wav` extension) with unit tests for valid keys and for traversal, double-slash, empty-segment, uppercase-prefix and wrong-extension rejections
- [x] 1.3 Stream route validates the audio asset's `r2_key` with the schema before building the redirect Location; a malformed key answers 500 with an error log instead of redirecting (unit test)

## 2. Schema and migration 0002

- [x] 2.1 Add the canonical status/type vocabulary module (story language version `draft | beta | published`, audio `pending | generating | qa | ready | error`) with guards, per design decision 2
- [x] 2.2 Extend `src/db/schema/content.ts`: `story_i18n` gains `seo_title`/`seo_desc`; `chapter_i18n` gains `script_json`, `est_minutes`, `text_version` (default 1), `similarity_flag` (default 0), `similarity_note`; `audio_assets` gains `lufs`, `provider`, `model`, `timings_json`, `cost_micros_usd`; new tables `collections`, `collection_i18n`, `story_collections`, `voices`, `story_cast`, `story_restrictions`; unique indexes on `audio_assets(chapter_i18n_id, version)` and `audio_assets(r2_key)`, catalog index `story_i18n(lang, status)`; type exports updated
- [x] 2.3 Generate migration 0002 with drizzle-kit, hand-review the SQL (additive only: no drops, renames or type changes), apply it to the local D1
- [ ] 2.4 Verify migrated-local behaviour: existing seed rows still stream and revalidate — full Vitest and Playwright suites green against the migrated database

## 3. Query layer

- [x] 3.1 Story by language and slug, published-only by default with an explicit include-unpublished flag for pipeline/admin use; draft and beta never leak to the default path (unit tests)
- [x] 3.2 Story with its ordered episodes and the free/paid boundary from `stories.free_chapters` (a tale is fully free); unit tests include the three-free-chapters book case of the access model
- [x] 3.3 Catalog listing filtered by type, collection, age range and length bucket (`est_minutes`: under 6 / 6–10 / over 10 minutes), with publication state and market restrictions applied in SQL (unit tests)
- [x] 3.4 Collections: list and resolve by per-language slug with their published stories (unit tests covering the three delta scenarios: per-language listing, membership removal, unique slug resolution)
- [x] 3.5 Restriction enforcement: a story restricted in a language until a future date is absent from that language's queries but present in unaffected languages (unit test)
- [x] 3.6 Cast lookup per story and language joined to voices (unit test)

## 4. Seed

- [x] 4.1 Extend `scripts/seed.ts`: "Brothers Grimm" and "Oz series" collections with per-language rows, 4–6 seed voices, cast rows for both demo stories, SEO fields, `est_minutes`, `text_version`, and one restriction demo row (draft story, `de`, until 2027); every R2 key validated through the shared schema
- [x] 4.2 Run the seed locally against the migrated database and prove idempotency (second run converges to identical state); full e2e suite green including free-chapter playback and revalidation

## 5. Deploy and verify

- [ ] 5.1 Push and let CI apply 0002 to staging and deploy; run the staging seed; verify the health endpoint and free + paid playback on staging
- [ ] 5.2 Run the manual production deploy workflow (its migrate step applies 0002); verify health on production D1, noindex intact and isolation unchanged (no subscription rows, staging-signed webhook still rejected)
- [ ] 5.3 `openspec validate --strict` passes for the change and all tasks are checked off
