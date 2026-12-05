## Context

- The home page (`src/app/[lang]/(site)/page.tsx`) renders, in order: the one-line `h1` tagline, then "Tonight's story" (`h2`), then the tonight card (cover, details, full `<Player>`). The full player handles resume, the media session, bedtime mode and listen tracking.
- Listening is measured like this: the player beacon sends events to `POST /api/listen` (`src/lib/analytics/ingest.ts`), which writes `listen_events` keyed by `chapter_i18n_id`. The ingest drops any id that is not a publicly playable chapter version. A nightly rollup writes `listen_rollups` (per day × chapter version), and `src/lib/analytics/metrics.ts` computes the gate metrics from those rollups. Tale completion is `SUM(completions) / SUM(starts)` over tale rows.
- Free audio is redirected by `/api/stream/<assetId>` to the public media bucket, whose origin is already pinned in the CSP (`CSP_MEDIA_ORIGINS`).
- The G1 gate clock runs from 2026-12-04 for 28 days. Nothing in this change may move the gate numbers.
- Owner constraints: cover above the player on story pages; per DESIGN.md, only the story may be prominent; "Narrated by AI voices" uses one wording per language everywhere.

## Goals / Non-Goals

**Goals:**

- Let a visitor hear the multi-voice cast in under a minute, from the top of every enabled language's home page, with no navigation.
- Keep sample plays out of every gate metric, structurally and not by convention.
- Measure sample plays on their own: starts and completions per language and day.
- Every sample is traceable to an approved narration of a published tale and carries a recorded human approval.

**Non-Goals:**

- No sample on story pages, the language chooser or series pages (possible later).
- No rotating or A/B-tested samples. One live sample per language.
- No conversion attribution from a sample play to a later tale play. That would need a cross-session identifier, which the anonymity rules forbid. Comparing daily totals is enough for this decision.
- No change to the tonight card, the full `Player`, `/api/listen` or `listen_rollups`.

## Decisions

### 1. Samples are their own table, not `audio_assets` rows

New table `voice_samples`: `id`, `lang`, `source_audio_asset_id`, `start_ms`, `end_ms`, `r2_key` (public bucket, e.g. `samples/<lang>/<id>.mp3`), `bytes`, `duration_s`, `lufs`, `status` (`draft` | `live` | `retired`), `approved_by`, `approved_at`, `created_at`. A partial unique index on `(lang) WHERE status = 'live'` enforces one live sample per language.

_Alternative considered:_ a new `audio_assets` row with a `kind` column. Rejected. `audio_assets` is keyed by `chapter_i18n_id`, and every consumer (stream handler, publish, metrics joins, sitemap/podcast feeds) assumes one row means one episode. A kind flag would have to be filtered in all of them, and one missed filter puts the sample in a podcast feed or in the gate numbers. A separate table cannot leak.

### 2. Served straight from the public bucket

The sample is free audio, so the page renders its public media URL directly (`<audio preload="none" src=…>`). No Worker route is involved and the existing "Public delivery of free audio" requirement covers it with long-lived cache headers. Each `id` maps to a new key, so cache invalidation is never needed. The media origin is already in the CSP and no nonce is involved, so ISR is unaffected.

### 3. Separate, minimal sample player component

`VoiceSample` is a small client component: a play/pause button, one line of text, a thin progress bar, and the narration statement. It has no resume, media session, bedtime mode, sleep timer or autoplay-next. It reuses the player's styling tokens and its accessible-button pattern. Playing the sample pauses tonight's player and vice versa: both listen for a page-level `fabaluna:play` custom event, so the two never play at the same time.

_Alternative considered:_ reusing `<Player>` with a "sample" prop. Rejected. The full player's analytics, resume store and media session all key off `chapterId`. A sample prop would have to bypass each of them, and that is exactly how sample plays would leak into chapter metrics.

### 4. Sample events on their own path

New endpoint `POST /api/listen/sample` with the same guards as `/api/listen`: same-origin, `LISTEN_LIMITER` rate limit, capped body, zod validation. The body is `{ sampleId, type: "start" | "complete" }`. The id must be a `live` sample, otherwise the event is dropped. There is no session id or user id, because counting needs neither, so the anonymity requirement holds trivially. The endpoint increments a daily counter, `voice_sample_days(day, lang, sample_id, starts, completions)`, with an upsert. There are no raw events and no nightly rollup, so nothing needs a retention policy.

`metrics.ts` gate queries remain untouched; `pnpm metrics gates` prints a sample line below the gate block, clearly labelled as outside the gates: sample starts and completions, plus that language's tale starts over the same window as context.

_Alternative considered:_ new `type` values in `listen_events`. Rejected. The ingest's chapter-id check would drop them, and loosening that check would put the gate tables one bug away from contamination.

### 5. Picking the excerpt: pipeline command, human ear decides

`pnpm pipeline sample cut --lang <lang> --asset <audioAssetId> [--start <ms> --end <ms>]`. Without offsets, the command uses the asset's `timings_json` to propose the 30–45 s window with the most speaker changes that starts and ends on segment boundaries. It cuts with ffmpeg, adds a short fade-in and fade-out, measures LUFS/true-peak against the episode bar (−16 LUFS, TP ≤ −1.5 dB), uploads, and writes a `draft` row. `pnpm pipeline sample approve <id> --by <name>` records the approval and flips the row to `live`, retiring the previous live sample in the same batch. The command refuses an asset that is not approved or whose story-language version is not published. That covers Sandmann's sign-off for German, because a de version is published only after his review.

### 6. Placement and copy

The control sits between the `h1` tagline and the "Tonight's story" `h2`, so the sample comes before the story without becoming a hero. It is one line with an inline play button, for example `▶ Hear the voices — 40 seconds from "Rumpelstiltskin"`, and the narration statement is next to it in small text. On phones it lands above the tonight card's cover, which is the point. Tonight's story stays the first _story_ on the page because the sample is not a story entry and does not link to one. The duration is shown so the 40-second commitment is clear.

## Risks / Trade-offs

- [The sample competes with tonight's story for attention] → One line, no image, no card. The finish review checks it against the DESIGN.md prominence rule.
- [A sample played to the end, then a tale started, still inflates nothing, but a sample that _replaces_ a tale play could slightly lower tale starts] → Acceptable: this lowers the gate's denominator, not its ratio. The sample line in `metrics gates` makes the effect visible.
- [A bad excerpt, such as a weak line or a mid-sentence cut, undercuts the whole point] → Cuts happen only on segment boundaries, a human listens before `approve`, and the owner picks the passage for en.
- [Bots inflating sample counts] → Same-origin, the rate limiter, and `live`-only ids. The counts are a directional signal, not a gate.
- [Language with no live sample] → The control does not render at all. Covered by a scenario and a test.

## Migration Plan

1. Migration `0011_voice-samples.sql`: `voice_samples` and `voice_sample_days`, applied to staging, then production (by database NAME `fabaluna-db-staging` for staging; see the AGENTS gotcha).
2. Ship the code dark: with no live rows, the home page is unchanged.
3. Cut and approve the en sample, then the de one, on staging. Verify, then on production.
4. Deploy with `pnpm deploy:prod` from the laptop (indexing build).

Rollback: retire the live rows (`status = 'retired'`) and the control disappears without a deploy. The tables are additive.

## Open Questions

- Which passages? Proposal: en from a dialogue-rich published tale (the owner picks after hearing 2–3 candidates the command proposes); de from the German version of a tale Sandmann has already signed off.
- Final wording of the line ("Hear the voices" or "Hear how it sounds") in en, and the de strings for Sandmann.
