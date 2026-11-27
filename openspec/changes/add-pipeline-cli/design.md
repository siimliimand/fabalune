## Context

Everything the pipeline writes already exists; nothing that runs it does.

- The content schema (C04) is complete for this change: `stories` carries the PD provenance (`source_collection`, `pd_source_ref`, `pd_notes`, `original_author`, ages, `free_chapters`), `story_i18n` the per-language text and review columns, `chapter_i18n` `script_json`/`est_minutes`/`text_version`/`similarity_flag`, `audio_assets` the full provenance record (`lufs`, `provider`, `model`, `timings_json`, `cost_micros_usd`) and the `pending→generating→qa→ready→error` vocabulary, plus `voices`, `story_cast`, `story_restrictions`. No migration is needed for content; migration 0004 adds only the two approval recordings (`story_i18n.edited_by`, `audio_assets.approved_by`/`approved_at`) that the specs require but no column carries.
- The publish contract exists: `POST /api/admin/revalidate` takes `{ tags, paths }` with a bearer `REVALIDATE_TOKEN`; the cache-tag contract (`story:<id>`, `catalog:<lang>`, `lang:<lang>`, member tags on collection hubs) is pinned in `src/lib/cache-tags.ts` and importable from `pipeline/` (the plan's rule: `src/` never imports `pipeline/`; `pipeline/` may import `src/` shared types and pure modules). Sitemaps are dynamic, so "publish refreshes the sitemap" needs no publish-side work.
- Laptop access precedents: the seed shells out to `wrangler d1 execute --file` and `r2 object put`, proven but not parameterized. The plan §7.7 assumed "Drizzle's HTTP driver against the D1 REST API" — drizzle-orm 0.45.4 exports no `d1-http` driver (checked in `node_modules/drizzle-orm/package.json`), so that mechanism must be replaced (§13's open question, assigned to this design). The plan's secrets table already provisions the alternative: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` for "Pipeline, CI".
- Plan §3 pins the pipeline stack: `@elevenlabs/elevenlabs-js` 2.80.0 ("Pipeline only; never imported by the web app"), ffmpeg 6.1.1 (installed), `tsx` + `commander` 15.1.0, zod for artifacts. §4 reserves `pipeline/` (cli.ts, steps/, providers/, prompts/). §7.7 fixes the script format, the retry policy (3 attempts, 2 s apart), the mastering chain, the ElevenLabs specifics (≤ 10 voices per dialogue request, `previous_request_ids` ≤ 3, ≤ 3 pronunciation dictionaries, MP3 192 kbps segments below the Pro tier, an EU-residency host), and the two generation modes the spike was to compare.
- The seed uploads every fixture key — including paid chapters' — to both buckets for test convenience. For real content that would break audio-delivery "Private storage" (paid audio must have no public address). Publish enforces real placement; the seed's habit is corrected for fixtures in this change.
- C02's artifacts (skeleton, model/mode comparison, cost per finished minute) are absent from the repository; the G0 gate's audio validation happened outside it. This change absorbs the comparison rather than pretending the evidence exists.
- The similarity gate needs a source text to compare against; the `source` step stores the fetched PD text as a private artifact, which is also the reference the fresh-retellings requirement compares retellings against.

## Goals / Non-Goals

**Goals:**

- The four baselines implemented end to end: a single operator can take a PD source to a published, narrated episode entirely from the command line, with every approval recorded and every paid request costed.
- Resumable, idempotent, cost-bounded: interruption loses nothing; nothing regenerates without `--redo`; no batch starts over the configured limit.
- Mechanisms shaped for what follows: C17 builds on the `localize` sheet, C19 reads `script_json` for the script editor, C21 moves the same pure logic into Workflows.

**Non-Goals:**

- No admin UI — C19/C20. No localization workflow depth beyond the sheet plus the draft translation — C17 owns sheets at scale, per-language casts and review flows.
- No cover production — §7.10 assigns art to the pipeline later; this change ships only the approval gate that keeps unapproved covers out of the public bucket.
- No Cloudflare Workflows/Container — C21. No podcast feed — C09. No publishing of real content to production — the owner's content production precedes C13; this change verifies on staging only.
- No on-demand audio (decision D, Stage 6). No German content — the `localize` command exists, the German catalog is C17/C18.

## Decisions

### 1. Laptop→D1: a typed REST client (plan §13 answered)

The pipeline speaks to the D1 REST API directly — `POST /accounts/{account_id}/d1/database/{database_id}/query` with parameterized statements and array batches — behind a ~60-line typed client in `pipeline/io/d1-rest.ts`. Verified live on the first title (2026-11-27): the REST endpoint accepts ONE query object per call — a top-level array of statements is rejected ("Expected object, received array") — so batches run as sequential parameterized statements in order (non-transactional; the predetermined-ULID idempotency covers it, unchanged). Also verified live: story_i18n carries no updated_at column and eleven_multilingual_v2 does not support the dialogue endpoint (see decision 5).

Chosen over: the wrangler shell-out (no parameterized statements; hand-escaping long story text is how injection bugs happen); an ingest API on the Worker (new auth surface and code for one operator's writes); and pinning an old drizzle-orm for its removed `d1-http` driver (a downgrade to avoid 60 lines). Drizzle remains the schema and migration tool; the pipeline's writes are a handful of row-shaped statements per publish, zod-validated on read-back. Database ids for both environments come from `wrangler.jsonc`'s values into the pipeline config. **Publish idempotency**: row ULIDs are generated into the state manifest before the first write, so a re-run after a partial REST failure writes the same rows again instead of duplicating them.

### 2. R2 via the S3 API, with placement enforced

`pipeline/io/r2-s3.ts` uses aws4fetch (R2's documented tiny S3 client; the one dependency addition the plan's stack table doesn't name — recorded here) against `https://<account>.r2.cloudflarestorage.com`. Placement follows audio-delivery "Private storage": a free chapter's finished master is copied to the **public** bucket (its published address) and kept in the private bucket; a paid chapter's master goes to the **private bucket only**. If `free_chapters` shrinks, publish deletes the now-paid chapters' stale public objects under `<lang>/<slug>/`. Masters, segments, scripts, transcripts and state manifests live only in the private bucket under `pipeline/<story-slug>/<lang>/…`. The upload helper refuses `covers/…` keys unless the story's state records a cover approval — the content-pipeline "Cover approval" gate exists before any cover production does.

### 3. Code layout: `pipeline/` for IO and steps, `src/lib/pipeline/` for pure logic

Pure logic — the speaker-script schema and checks (calm tones, cast membership, cast consistency), the similarity detector, bucket placement, cost math, the status ladder — lives in `src/lib/pipeline/` so unit tests and (later) the admin UI and Workflows use exactly what the CLI runs. Everything touching node APIs, the network, ffmpeg or the ElevenLabs SDK stays in `pipeline/`. The import direction stays one-way: `pipeline/` imports `src/lib/*`; nothing in `src/` imports `pipeline/`.

### 4. State model: manifests in the private bucket, drafts local

Each `(story, lang)` has a state manifest — the step ladder, per-item statuses with input hashes, recorded costs, predetermined row ids — stored in the private bucket, so any laptop can resume. Owner-edited drafts (retell text, about block, localization sheet) live in a git-ignored local `pipeline/work/` directory the owner edits in their editor; the steps that consume them upload the finalized version to the private bucket (scripts and segments are retained there per audio-narration "Segment retention"). A step skips items whose input hash is unchanged; audio regenerates only on `--redo <line>|all` — the pipeline never silently regenerates non-deterministic speech.

### 5. Voice generation: line-by-line default, dialogue mode for the comparison

Line-by-line (one TTS request per line, 3 attempts, 2 s apart, per the unejutumaa.ee-proven plugin) is the default. `voice --mode dialogue` implements Text-to-Dialogue in chunks of ≤ 2000 characters with `previous_request_ids` (≤ 3) for continuity across chunks. Both modes share the retry, resume, cost-capture and retention machinery, so the C02 comparison runs them side by side on the first title instead of being hand-waved. Voices and settings come from `voices.settings_json` via the story's cast sheet; the model and mode are recorded per asset in `audio_assets` (audio-narration "Audio provenance"). Requests use the EU-residency host when configured. Below the Pro tier, segments are MP3 192 kbps (§7.7's confirmed constraint).

**Verified against provider docs 2026-11-27** (pricing research in the first-title run): `mp3_44100_192` needs Creator tier or above — confirmed, the pipeline's assumption holds; **EU data residency is Enterprise-only** (the `eu.residency` host rejects Creator/Pro keys), so `ELEVENLABS_EU_HOST` defaults to **false** and stays an explicit flip for an Enterprise workspace; the QA transcription uses `scribe_v3` (`scribe_v1` is deprecated); and pronunciation dictionaries on `eleven_multilingual_v2` honour **alias tags only** (phoneme/IPA tags need v4-class models) — dictionary files must use aliases.

### 6. Mastering: the §7.7 chain with the measurement as the gate

ffmpeg: decode segments → concat with `pause_after_ms` silences (capped at 5 s) and per-speaker gain → two-pass `loudnorm` (integrated −16 LUFS, true peak ≤ −1.5 dBTP) → 3-second tail fade-out → MP3 CBR 96 kbps mono 44.1 kHz (the published format: byte-range seeking and podcast/Yoto compatibility). The measured integrated loudness and duration are parsed from `loudnorm`/`ffprobe` output into the state manifest; the `qa` step re-measures the mastered file and the gate is the measurement, never the intent.

### 7. QA: transcription aligned against the script

`qa` transcribes the mastered episode with ElevenLabs Scribe and compares it to the script after normalization (case, punctuation, whitespace). Tolerance, made explicit: episode-level word error rate ≤ 2% **and** zero missing sentences. Failures list the offending lines for regeneration (the spec's scenario) and keep the episode unpublished. Line-level timings — cumulative segment offsets — go into `audio_assets.timings_json`, satisfying audio-narration "Timings" (line or word; read-along highlighting in Stage 6 can upgrade to word timings).

### 8. Editorial enforcement: checks as pure functions, approvals as columns

Story-bible checks are pure functions in `src/lib/pipeline/`: tale 900–1400 words and episode 1200–1600 words, flagged when out of range with a recorded owner override (`--allow-out-of-range`); the recap sentence required on episodes 2+ (the retell's output format carries it as an explicit field, so its presence is checkable); calm tones and cast membership enforced by the script schema; the about block gated at 80–150 words. The fresh-retellings similarity check flags ≥ 8 consecutive identical words (case/punctuation-normalized) between a retelling and the stored source into `similarity_flag`/`similarity_note`, and publish refuses a flagged chapter — rewritten, not overridden. Approvals are recorded where audits look first: `edited_by` on the about block and `approved_by`/`approved_at` on the audio asset, set through publish flags; publish refuses and names the missing approval (the baseline's scenario), and refuses voice generation on any story whose English master has no recorded editor (the ordered-steps rule).

### 9. Localize: the sheet, then the draft translation

`localize` produces the localization sheet the localization spec requires — locally known title, character names, the traditional opening formula, the market's version of the tale — as an owner-editable artifact, then drafts the translation following the sheet into a `draft` `story_i18n`. Review states, per-language casts and the review flow stay C17; the sheet format is chosen now so C17 inherits it.

### 10. Cost: captured per request, bounded per batch

A pricing-table module (provider × model rates, owner-updatable, per §7.7's cost-per-minute reporting) prices every request; costs accumulate per item in the manifest and per asset in `audio_assets.cost_micros_usd` (integer micro-dollars, the schema's convention). Before any batch, the estimate is compared against `PIPELINE_COST_LIMIT_USD` (default 25); over the limit the pipeline refuses and reports estimate and limit (the baseline scenario). `status` reports cost per story and language alongside the waiting step — the ADDED "Pipeline status report" requirement.

### 11. The provider seam stays thin

`providers/elevenlabs.ts` and `providers/llm.ts` wrap the SDK and an OpenAI-compatible chat client (`LLM_BASE_URL`/`LLM_API_KEY` — the plan's own environment names, so the owner picks the provider without a code change). Responses are zod-validated; prompts are versioned files in `pipeline/prompts/`. The `cast` helper (list/set `voices` + `story_cast`) keeps cast management on the command line, as the "Command-line operation" requirement requires.

### 12. Verification posture: staging carries the first real title; production stays empty

The first real title — The Three Little Pigs (Jacobs 1890, folk tale, so the null-author path is exercised too) — runs end to end against **staging**, producing `docs/spikes/pipeline-cli-first-title.md`: the model × mode comparison, cost per finished minute, QA flag rate — the C02 evidence, finally in the repository. Production receives only the additive migration and the usual isolation sweep (0 content rows unchanged); publishing real content to production is the owner's content work before C13 opens indexing. A dry-run mode exercises the refusal gates (missing approvals, similarity flag, active restriction) without writing.

## Risks / Trade-offs

- [D1 REST partial writes] → publish row ids are predetermined in the manifest, so re-runs converge; steps write dependencies before dependents. The one genuine weakness of a non-transactional batch, made idempotent instead of ignored.
- [Provider drift (SDK versions, EU host availability, tier limits)] → thin adapters, zod-validated responses, model/mode/host all explicit config; §7.7's documented constraints (segment bitrate below Pro, dictionary limits) are encoded where they bind.
- [ffmpeg loudness edge cases on very short segments] → `qa` re-measures the mastered file; the gate is the measurement.
- [Credential scope mistakes] → least-privilege recipe in the runbook: the API token scoped to D1 edit on the two databases, S3 keys scoped to the two bucket pairs, secrets only in the git-ignored pipeline env file.
- [LLM provider identity is still the owner's] → the provider-agnostic client means the pipeline is buildable and testable before the choice; only the key and base URL change.
- [Cost overrun] → the default limit is deliberately low, estimates precede every batch, and provider spending alerts stay on (plan §12).
- [The C02 gap] → absorbed by the first-title task; if the owner holds private spike data, the task shrinks to recording it.

## Migration Plan

1. Local: migration 0004 applied locally; `pnpm check` and the full e2e/device suites green (the disclosure renders the seeded editor).
2. Push: CI deploys staging; the deploy script applies migration 0003→0004 to staging D1; seed re-run unaffected.
3. First real title end to end on staging (both generation modes on chapter 1), the comparison report written, staging sweep green including the refusal gates.
4. Manual production deploy: migration applied; health, noindex posture and isolation re-verified; **no** production publish exercised.
5. Rollback: redeploy the previous Worker version; the added columns are inert for old code, pipeline state is additive, no published content is at risk.

## Open Questions

None blocking. The LLM provider and the ElevenLabs tier are owner provisioning, recorded in the runbook task; the first title's pick is confirmable when the run starts.
