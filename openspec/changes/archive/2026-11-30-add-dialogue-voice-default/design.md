## Context

The pipeline's voice step (`pipeline/steps/voice.ts`) defaults to line-by-line TTS: one request per script line, per-line segments in the private bucket, per-line redo. `--mode dialogue` (Text-to-Dialogue) exists but was a comparison path, chunked at a hardcoded `DIALOGUE_CHUNK_CHARS = 2000` (the v3-era docs' recommendation). The narration model moved to `eleven_v4` on 2026-11-28 (both `ELEVENLABS_MODEL` and `ELEVENLABS_DIALOGUE_MODEL`), whose documented per-request limit is 100,000 characters.

On 2026-11-30 the owner listened to four renders of the same pigs script — line vs dialogue mode across v2/v3/v4 — and chose the **single-request dialogue render on v4** (4,970 chars, one request, first try, $0.3976). Dialogue mode is one continuous performed scene: pacing, pauses and character energy are the model's choices across the whole tale, which per-line generation cannot reproduce even with context parameters. Experiment artifacts: `/tmp/fabaluna-listen*` + the byte-exact staging archive `~/fabaluna-ab-archive-2026-11-30/` (staging was restored to its pre-experiment state, sha256-verified).

Downstream steps checked for mode coupling: `master.buildSegmentPlan` prefers line items whenever any exist (a stray line item would silently master over a dialogue render); `qa` aligns transcript words to script lines purely by text (`alignSentences`) with no dependency on line timings — dialogue-compatible as-is; `publish` is mode-agnostic (consumes the master key).

## Goals / Non-Goals

**Goals:**

- Dialogue mode (one continuous performance) becomes the tale/episode default; a tale renders as ONE provider request whenever the script fits the per-request budget.
- Line-by-line stays a first-class selectable mode for targeted per-line repair — the $0.01 escape hatch survives.
- Mastering becomes mode-aware: the master is built from the mode the voice step actually completed with.
- The experiment's temporary chunk-budget hack lands properly as configuration.
- A German dialogue-mode sample validates the default for the German launch (unpublished, noindex).
- The `content-pipeline` spec reflects the new default without weakening the no-silent-regeneration guarantee.

**Non-Goals:**

- No re-voicing of the published staging pigs title (owner's separate listen decision; the doc already notes it "stays until the owner chooses to re-voice").
- No changes to mastering chain, QA gates, pricing table, publish gates, or any web/D1/R2 surface.
- No context-chained line mode (previousText/nextText experiments) — rejected: it cannot reproduce the performed-scene quality the owner chose.
- No voice/cloning, casting, or cover work.

## Decisions

1. **Default mode = dialogue, per episode.** `voice` runs Text-to-Dialogue unless `--mode line` is passed. Rationale: the owner's listen verdict; identical list-rate cost (both modes billed $0.3976 for the same 4,970 chars); v4 durations now comparable across modes (5:29 line vs 5:36 dialogue, where v3's dialogue ran +50 s). Alternative rejected: context-chained lines (previousText/nextRequestIds) — keeps per-line assets but produces line-by-line performances, not the continuous scene the owner picked.

2. **Chunk budget becomes config: `ELEVENLABS_DIALOGUE_CHUNK_CHARS`.** Empty (default) → derived from the dialogue model: `eleven_v4` → 100,000 (the documented API limit, so "one request" is the norm for any realistic episode — chapters are ≤ ~15k chars), any other model → 2,000 (the legacy conservative budget). An explicit value always wins. This keeps the 2000-char path alive as the instant fallback for oversized scripts or provider quirks, with no code change. Alternative rejected: hardcoding 100k unconditionally — a provider-side limit change or a non-v4 model would then need a code edit to fall back.

3. **The completed voice mode is recorded in the manifest.** `stepStateSchema` gains an optional `mode: "line" | "dialogue"`; the voice step writes it on completion. Absent mode (all archived manifests, e.g. the staged pigs) → legacy behavior, so existing state behaves exactly as today.

4. **Master's plan selection becomes mode-aware.** `buildSegmentPlan` reads the voice step's recorded mode: dialogue → chunk items; line → line items; absent → the current lines-first heuristic (back-compat). This kills the trap where one stray done line item makes the master silently build from a line prefix over a finished dialogue render. Unit-pin both precedence directions.

5. **QA unchanged — verified.** Per-line defect naming works in dialogue mode because `alignSentences` needs only the transcript text and script lines; Scribe word timestamps are not consumed per line. The first dialogue-mode episode gets a real `qa` run in this change's verification anyway (the v3 comparison render was never QA'd).

6. **CLI ergonomics.** `voice`'s `--mode` default flips to `dialogue`; passing `--redo <line-number>` while in dialogue mode fails loudly with a message naming `--mode line` (today a line number is silently ignored in dialogue mode — silent no-ops are against the house rules).

7. **German validation sample (unpublished).** Localize the pigs to `de` → owner quick pass → `script --lang de` → `cast set` German voices (same provider voice IDs; `voices.lang = 'de'` rows) → `voice` (new default) → `master` → owner listens. The story stays draft/noindex; no reviewer sign-off is consumed; nothing publishes. This is the first dialogue-mode German audio and directly de-risks the `launch-german` content production.

## Risks / Trade-offs

- [Repair economics shift: a flagged line in dialogue mode costs a full-episode re-roll (~$0.40) and a re-listen, and a re-roll can introduce a new defect elsewhere] → line-by-line remains selectable per episode for surgical repair; QA gates catch defects before publish; observed v4 defect pressure is low (51 requests across the experiment, 0 failures, 0 retries).
- [Long single requests: one request generating ~6 min of audio took minutes of wall time; a mid-stream drop re-rolls the whole segment] → the retry policy (3 attempts) and per-segment resume machinery are unchanged; the budget override allows instant re-chunking without a code change if a provider limit tightens.
- [Dialogue-endpoint behavior beyond the one verified data point (4,970 chars on v4): the 2,000-char budget was the documented recommendation for the old model, and German is unheard in this mode] → the German sample and the first real titles run through QA before publish; the budget override is the escape hatch.
- [Non-determinism across re-rolls: the owner may prefer an earlier performance of an episode] → accepted; line mode covers surgical fixes. (Retaining every roll in R2 was considered and rejected as scope creep for a single-operator pipeline.)
- [Mixed-mode state on existing stories] → the mode-aware precedence (decision 4) plus back-compat fallback; unit tests pin both directions.

## Migration Plan

Laptop-side only — the pipeline never ships in the Worker bundle, so there is no deploy step. Land the code + tests → `pnpm check` → update the runbook's pipeline section (new default, repair loop, budget key) → the next title produced with `pnpm pipeline` exercises the default end to end on staging. Rollback: pass `--mode line` (per run) or set `ELEVENLABS_DIALOGUE_CHUNK_CHARS=2000` (per environment); reverting the default in code is a one-line change if the owner ever wants it.

## Open Questions

- Whether to re-voice the staged pigs title with the new default is the owner's listen decision — the rendered v4 dialogue master from the experiment already sits at `/tmp/fabaluna-listen-v4/` for that purpose. Not a task of this change.
- Whether books (multi-chapter, per-chapter episodes) should ever prefer line mode for character-heavy chapters is deferred until the first book goes through production; the per-episode default applies to chapters the same as tales.

## Amendments (2026-11-30, from the staged verification + German sample)

1. **Voice rows are per PROVIDER VOICE, not per language.** `setVoice` upserts by (provider, provider_voice_id) — decision 7's "`cast set-voice` rows with `--lang de`" is impossible through the CLI and would silently overwrite the existing row's `lang`. The schema's actual model: one `voices` row per provider voice (`voices.lang` informational), per-language assignment in `story_cast` (story+lang). The German cast therefore reuses the English voice rows via `story_cast` de entries. A `launch-german` change should decide whether true per-language voice rows (e.g. a German-native narrator voice) need a CLI/schema extension.
2. **`applyLocalization` does not create the target-language manifest**, although `script`/`cast set` for a translation require one (`requireManifest(slug, lang)`). The de manifest was created as a one-off clone (verbatim `rowIds`, `localize` step/item carried over). A follow-up change should have localize create it.
