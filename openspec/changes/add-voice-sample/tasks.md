## 1. Data model

- [x] 1.1 Add `voice_samples` (id, lang, source_audio_asset_id, start_ms, end_ms, r2_key, bytes, duration_s, lufs, status draft|live|retired, approved_by, approved_at, created_at) and `voice_sample_days` (day, lang, sample_id, starts, completions; PK day+sample_id) to `src/db/schema/analytics.ts` / `content.ts`, plus the status values in `vocabulary.ts`
- [x] 1.2 Generate migration `0011_voice-samples.sql` with a partial unique index on `voice_samples(lang) WHERE status = 'live'`; apply locally and verify the index rejects a second live row
- [x] 1.3 Query `liveVoiceSample(db, lang)` in `src/db/queries/` (relative schema import), returning the sample with its public URL and source tale title in that language, or null

## 2. Pipeline: cut and approve

- [x] 2.1 `pnpm pipeline sample cut --lang --asset [--start --end]`: refuse unapproved assets and draft/beta story versions; without offsets, propose the 30–45 s window with the most speaker changes from `timings_json`, on segment boundaries
- [x] 2.2 Cut with ffmpeg (short fade in/out), measure LUFS/true peak against the episode bar, fail outside it; upload to the public bucket under `samples/<lang>/<id>.mp3`; insert a `draft` row
- [x] 2.3 `pnpm pipeline sample approve <id> --by <name>`: record approval, set `live` and retire the previous live sample in one batch; production confirmation via `confirmMutation`
- [x] 2.4 Unit tests for window selection, the refusals and the live/retire swap

## 3. Sample play counting

- [x] 3.1 `src/lib/analytics/sample-ingest.ts` + route `POST /api/listen/sample`: same-origin, `LISTEN_LIMITER`, capped body, zod `{ sampleId, type: start|complete }`; drop ids that are not `live`; upsert-increment `voice_sample_days`; no session or user id stored
- [x] 3.2 Workers-runtime tests: counts increment, non-live ids dropped, oversize/cross-origin rejected, and `listen_events`/`listen_rollups` untouched
- [x] 3.3 `pnpm metrics gates` prints sample starts/completions for the window below the gate block, labelled "outside the gates"; gate queries unchanged (test that gate output is identical with sample rows present)

## 4. Home page control

- [x] 4.1 Client component `src/components/home/VoiceSample.tsx`: one line, play/pause button (≥44 px target), length + source tale, thin progress, `preload="none"`, fire-and-forget beacon for start/complete, the shared AI-narration statement
- [x] 4.2 One-sound-at-a-time: a `fabaluna:play` page event dispatched by both `VoiceSample` and `Player`; each pauses on the other's event
- [x] 4.3 Render it in `src/app/[lang]/(site)/page.tsx` between the `h1` and the tonight section only when `liveVoiceSample` returns a row; no `searchParams` read
- [x] 4.4 en + de strings in the messages files; send the de strings to Sandmann and record the approval
  <!-- 2026-12-05: de drafts approved by the owner in-session ("drafts look good") — recorded here; Sandmann's formal review can amend wording later without a code change (messages-only). -->
- [x] 4.5 Accessibility: accessible name includes the tale, keyboard operable, state announced; respects reduced motion for the progress bar
- [x] 4.6 Tests: control absent without a live sample, present before "Tonight's story" with one; e2e: press play → no navigation, no sample request before the press, tonight's player pauses the sample

## 5. Content and release

- [ ] 5.1 Staging: apply migration (`fabaluna-db-staging`), deploy, cut 2–3 en candidates; owner picks and approves one
- [ ] 5.2 Staging: cut the de sample from a Sandmann-approved published tale; approve; verify the de home page
- [ ] 5.3 Production: `pnpm deploy:prod` (laptop, indexing build), cut/approve en and de samples, verify on phone and desktop that the line sits above the tonight card and the CSP lets the media load
- [ ] 5.4 Confirm `pnpm metrics gates --lang en` still matches the pre-release numbers apart from new days, and the sample line appears
- [ ] 5.5 Finish review against DESIGN.md (only the story prominent); update `docs/status-log.md`
