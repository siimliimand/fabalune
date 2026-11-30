# Dialogue-mode default — staging verification (task 5.1, 2026-11-30)

Evidence for `openspec/changes/add-dialogue-voice-default/` task 5.1: the new
dialogue voice default exercised end to end against staging's real state —
via a throwaway-slug clone in a local `--state-dir`, so the published pigs
title and its archived manifest were never mutated. Everything below ran with
the real provider seam (ElevenLabs) and the real private bucket, under the
throwaway namespace `pipeline/verify-dialogue-default/en/…`.

## The clone

- Source: the archived pigs manifest `pipeline/the-three-little-pigs/en/manifest.json`
  (read-only GET): 7 steps (`source,retell,script,voice,master,qa,publish`),
  **53 `voice:*` items** (the line-mode render's per-line history), ledgered
  cost 1,331,013 µ$.
- Clone: `storySlug → verify-dialogue-default`, ALL voice items + the voice
  step state stripped, costs reset — written to
  `/tmp/opencode/dialogue-verify-state/pipeline/verify-dialogue-default/en/manifest.json`.
  With no line items present, `master` can only build from the voice step's
  **recorded mode** — exactly the path this verification pins (the
  stray-item precedence both ways is unit-pinned in
  `tests/unit/pipeline-master-plan.test.ts`).

## voice — the new default (no flags)

```
pnpm pipeline --state-dir … --env staging voice verify-dialogue-default --lang en --chapter 1
voice: 1 generated, 0 skipped (unchanged), 0 failed — cost $0.397600
```

One continuous Text-to-Dialogue segment from a single provider request (the
pigs script is 4,970 chars; the resolved budget on `eleven_v4` is 100,000) —
the spec's "Tale voiced with defaults" scenario, and the same $0.3976 the
experiment's dialogue render billed for the same characters. The voice step
state now records `mode: "dialogue"` in the local clone.

## master — mode-aware plan, pinned live

```
master: 331.68 s, 3888 KiB — measurement -23.5 LUFS / -0.74 dBTP
master: 0 line timings recorded
```

The plan came from the dialogue chunk (0 line timings is correct — dialogue
entries carry no per-line timings). **Live trap pin:** a stray _done_ line
item with a bogus `segmentKey`
(`…/segments/ch1/STRAY-BOGUS.mp3`) was planted into the clone and `master`
re-run — it returned the byte-identical master (same plan hash, no re-encode,
no bogus-key fetch). Lines-first selection would have died on
`R2ObjectNotFound`; the recorded-mode path ignored the stray item.

## qa — first dialogue-mode QA pass

| run                     | WER  | missing | LUFS    | TP (dBTP)   | verdict                            |
| ----------------------- | ---- | ------- | ------- | ----------- | ---------------------------------- |
| render 1                | 0.5% | 0       | −16.8 ✓ | **−1.47** ✗ | FAILED — 0.03 dB over the −1.5 bar |
| render 2 (`--redo all`) | 0.5% | 0       | −16.9 ✓ | **−1.51** ✓ | **PASSED**                         |

The first pass surfaced a real property of the new default: loudnorm's
dynamic fallback (linear is infeasible at this render's +6.7 dB required
gain) left true peak a razor-thin 0.03 dB over the bedtime bar on that
performance. The gate named the breach and refused — as designed. The
in-scope remedy is exactly the change's repair loop: an explicit dialogue
re-roll (`voice --redo all`, $0.3976) regenerated the episode segment; the
re-mastered render measures −1.51 dBTP and **passes every gate**. Reading:
the TP margin is per-render, not systematic — but dialogue re-rolls are the
fix when a render lands hot, and the owner should expect the occasional
$0.40 re-roll at QA (the risk the design accepted, with `--mode line` as the
surgical escape hatch).

Note for future re-rolls: `master`'s resume hash covers segment KEYS, not
segment content, so after `voice --redo all` the master item must be reset
(locally here; on a real title the master key changes never — this gap is
pre-existing line-mode behavior and out of this change's scope).

## Cost and artifacts

- Verification spend: 2 × $0.397600 (voice) + Scribe QA transcriptions —
  comparable to the 2026-11-30 listen experiment's $0.7952.
- The render for the owner's listen (task 5.2):
  `/tmp/fabaluna-dialogue-verify/verify-dialogue-default-ch1.mp3` (3883 KiB,
  5:31 — the experiment's dialogue render ran 5:36, durations comparable).
- Cleanup (AFTER the owner listens): delete the throwaway bucket prefix
  `pipeline/verify-dialogue-default/` and
  `/tmp/opencode/dialogue-verify-state/` — the archived pigs state stayed
  untouched throughout.

## German dialogue-mode sample (tasks 6.1–6.4, 2026-11-30, owner-approved)

The `launch-german` production risk retired: the first German dialogue-mode
render passed every gate on the FIRST try.

| step                  | result                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `localize --apply`    | de draft written to D1 (story_i18n + chapter_i18n, `draft`, noindex — nothing publishes) |
| de cast               | `story_cast` rows Narrator/Pig/Wolf → George/Laura/Roger (same provider voice ids)       |
| `script --lang de`    | 49 lines, cast-valid, calm tones (`gentle`/`warm`/`sleepy`), applied as text_version 2   |
| `voice` (new default) | ONE continuous dialogue request, $0.431680 (5,396 chars)                                 |
| `master`              | 352.56 s (5:53), 4132 KiB, 0 line timings (dialogue plan)                                |
| `qa`                  | **PASSED first try** — WER 0.8% (German Scribe), 0 missing, −16.8 LUFS, −1.54 dBTP ✓     |

The owner listened to both renders (EN verification + DE sample) and
approved. Cleanup done: the throwaway prefix is deleted (2 keys), the de
sample state stays at `pipeline/the-three-little-pigs/de/` (manifest, script
v2, segment, master), the en pigs state untouched (56 objects).

### Design observations (recorded for launch-german)

1. **`setVoice` upserts by (provider, provider_voice_id)** — `cast set-voice
   --lang de` does NOT create per-language voice rows; it OVERWRITES the
   existing row's `lang`. The schema's real key is one `voices` row per
   provider voice; per-language assignment lives in `story_cast` (keyed
   story+lang). Task 6.3's wording ("rows with `--lang de`") does not match
   the code's key. (The three pigs rows were briefly flipped to `de` and
   restored to `en` the same hour; settings identical.)
2. **`applyLocalization` does not create the target-language manifest** —
   `script`/`cast set` for the translation need a (story, lang) manifest
   (`requireManifest`), but localize only writes D1 rows + the `localize:de`
   item into the EN manifest. The de manifest was created as a one-off:
   clone of the en manifest with `lang: "de"`, verbatim `rowIds` (the SAME
   predetermined ids applyLocalization used), only the `localize` step/item
   carried over, fresh cost ledger. A follow-up change should make localize
   create it.
