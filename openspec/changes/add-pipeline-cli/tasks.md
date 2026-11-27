## 1. Foundations (dependencies, migration, pure modules, IO)

- [x] 1.1 Add devDeps `commander@15.1.0`, `@elevenlabs/elevenlabs-js@2.80.0`, `aws4fetch`; add the `pipeline` script (`tsx pipeline/cli.ts`); create the `pipeline/` layout per plan §4 (`cli.ts`, `steps/`, `providers/`, `prompts/`, `io/`) with the one-way import rule documented
- [x] 1.2 Pipeline config: a loader reading the git-ignored `.env.pipeline` (+ committed `.env.pipeline.example`): CF account id, D1 database ids (staging/production, from wrangler.jsonc's values), CF API token, R2 S3 keys and bucket names per env, `ELEVENLABS_API_KEY` + EU-residency host flag, `LLM_API_KEY`/`LLM_BASE_URL`/`LLM_MODEL`, `REVALIDATE_TOKEN` + site origin, `PIPELINE_COST_LIMIT_USD`
- [x] 1.3 Migration 0004 (additive): `story_i18n.edited_by TEXT NULL`, `audio_assets.approved_by TEXT NULL`, `audio_assets.approved_at INTEGER NULL` via drizzle-kit; schema columns extended; seed backfills `edited_by` on its fixtures and stops uploading paid-row keys to the public bucket (the audio-delivery fixture deviation); apply locally
- [x] 1.4 `src/lib/pipeline/script.ts`: zod speaker-script schema (`lines[{speaker, tone, pause_after_ms ≤ 5000, text}]`), the calm-tone rule (no shouting), cast-membership and cast-consistency checks; unit tests pin valid/invalid scripts
- [x] 1.5 `src/lib/pipeline/`: similarity detector (normalized text, ≥ 8 consecutive identical words → flag + note), bucket placement (`placement(freeChapters, chapter) → public+private | private-only`), cost math (micro-dollars, estimate vs limit), status-ladder types; unit tests each
- [x] 1.6 `pipeline/io/`: `d1-rest.ts` (parameterized query + array batch, zod-validated results), `r2-s3.ts` (put/get/head/delete via aws4fetch), `revalidate.ts` (bearer POST of tags/paths), `manifest.ts` (state read/write with predetermined ULIDs); `providers/elevenlabs.ts` (line TTS, dialogue chunks, Scribe STT, pronunciation dictionary upload, EU host) and `providers/llm.ts` (OpenAI-compatible chat), responses zod-validated
- [x] 1.7 `pipeline/cli.ts`: the nine commands plus `cast` (list/set voices and story_cast), a global `--env staging|production`, `--help` texts; `pnpm pipeline status` runs against no state without error

## 2. Text steps (source, retell, localize, script)

- [x] 2.1 `source`: fetch `--url` → normalized source artifact in the private bucket; create/refresh the story in `draft` (provenance, ages, `free_chapters`, `original_author`), chapters, the English `story_i18n`; optional `--restrict lang=until` rows; idempotent by slug
- [x] 2.2 `retell`: `prompts/retell.md` to the story bible — length targets, re-division of long chapters into 1200–1600-word episodes, an explicit recap field on chapters ≥ 2, calm ending, an 80–150-word about-block draft, `seo_title`/`seo_desc` drafts; zod-validated output written as local working drafts in `pipeline/work/`; length flags recorded; owner edits drafts in their editor; the similarity check compares drafts against the source artifact and sets `similarity_flag`/`similarity_note`
- [x] 2.3 `localize`: `prompts/localization-sheet.md` → the sheet (known title, character names, opening formula, market version) as an owner-editable artifact; the translation draft follows the sheet into a `draft` `story_i18n` for the target language
- [x] 2.4 `script`: text + cast sheet → speaker script validated by the script schema (cast members only, calm tones); `script_json`, `est_minutes` and the `text_version` bump written; the finalized script uploaded to the private bucket (retention)

## 3. Audio steps (voice, master, qa)

- [x] 3.1 `voice` line-by-line: one TTS request per line, 3 attempts 2 s apart, segments to the private bucket, input-hash skipping, `--redo <line>|all` as the only regeneration path, per-request cost captured, line offsets recorded
- [x] 3.2 `voice --mode dialogue`: Text-to-Dialogue chunks ≤ 2000 characters with `previous_request_ids` continuity; shares retry/resume/cost machinery with 3.1 for a fair comparison
- [x] 3.3 `master`: ffmpeg concat with `pause_after_ms` silences (capped 5 s) and per-speaker gain → two-pass loudnorm (−16 LUFS, TP ≤ −1.5 dBTP) → 3 s fade-out → MP3 CBR 96 kbps mono 44.1 kHz; measured loudness/duration parsed into the state manifest
- [x] 3.4 `qa`: Scribe transcription normalized against the script — episode WER ≤ 2% and zero missing sentences, offending lines listed on failure; loudness and duration re-checked against the measurement; failures keep the episode out of `ready`
- [x] 3.5 Offline test rig: fake TTS/STT providers and the committed tone fixture so `voice`/`master`/`qa` run in CI without network; tests pin retry, resume, no-silent-regeneration, cost capture and the mastering measurements

## 4. Publish and status

- [x] 4.1 Publish gates, each refusal naming what is missing: source recorded; similarity unflagged; the English master's editor recorded before localization/audio run; no active market restriction for the language; the about block 80–150 words with `edited_by` set (or the recorded length override); the audio asset signed off (`approved_by`) when publishing audio
- [x] 4.2 Publish writes: statuses → `published` via the D1 REST batch with manifest-predetermined ULIDs (re-run converges); the `audio_assets` ready row (next `version`, `r2_key <lang>/<slug>/ch<n>-v<v>.mp3`, bytes, `duration_s`, content type, `lufs`, provider, model, `timings_json`, summed cost)
- [x] 4.3 Publish files: master placed per `placement()` (free → public + private, paid → private only); stale public objects deleted when `free_chapters` shrinks; `covers/…` uploads refuse without a recorded approval
- [x] 4.4 Publish revalidation: `story:<id>`, `catalog:<lang>`, `lang:<lang>` (+ member tags) through the endpoint; sitemap freshness rides the dynamic route (no publish-side work)
- [x] 4.5 `status`: per story/language the furthest incomplete step, its blocker (missing approval / failed item / unmet gate) and the cost so far; a list-all mode; empty state handled
- [x] 4.6 Disclosure renders the editor: `DisclosureLabel`/`AboutBlock` show `edited_by` (reviewer line kept); `en.json` strings updated; seed fixtures display it

## 5. Local verification

- [x] 5.1 Unit suites green (script schema, similarity, placement, cost, status) with the existing unit/worker suites unaffected; `pnpm check` green — bundle budget unchanged because `pipeline/` is never bundled
- [x] 5.2 E2E green: the disclosure editor assertion added to `e2e/pages.spec.ts`; full suite plus device matrix pass
- [x] 5.3 Dry-run refusal demo against the seeded staging-like state: publish refuses without approvals, a similarity-flagged chapter blocks, an active restriction blocks — each naming its reason

## 6. Staging, first title, production

- [x] 6.1 Owner runbook: the pipeline setup section (least-privilege credentials recipe, ElevenLabs tier/host, spending alerts, cost limit) and a step-by-step title walkthrough
- [x] 6.2 CI staging deploy green (the deploy script applies migration 0004 to staging); seed re-run unaffected
- [ ] 6.3 First real title end to end on staging — The Three Little Pigs (Jacobs 1890, folk tale → null author path): source → retell → owner edit → script → `voice` in both modes on chapter 1 → master → qa → publish; record the model × mode comparison, cost per finished minute and QA flag rate in `docs/spikes/pipeline-cli-first-title.md` (the absorbed C02 evidence)
- [x] 6.4 Staging sweep: the tale page live at its slug, the sitemap lists it, the disclosure editor visible, free stream 302 → audio/mpeg + range 206, paid paths 401/403 unchanged, robots posture and beta fixture unchanged
- [ ] 6.5 Manual production deploy (additive migration): health, noindex posture and isolation (0 content rows) re-verified; no production publish exercised
- [ ] 6.6 Close out: `openspec validate --strict` passes, all tasks checked, plan §13's pipeline-access row answered, AGENTS.md current state updated
