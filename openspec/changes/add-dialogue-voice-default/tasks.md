## 1. Configuration and state plumbing

- [x] 1.1 `pipeline/config.ts`: add `ELEVENLABS_DIALOGUE_CHUNK_CHARS` (optional, empty default) + a resolver — explicit value wins, else model-derived (`eleven_v4` → 100000, anything else → 2000); add the row to `.env.pipeline.example` with the fallback rationale
- [x] 1.2 `pipeline/io/manifest.ts`: `stepStateSchema` gains optional `mode: "line" | "dialogue"`; the voice step records the completed mode via `setStepState` in both modes

## 2. Voice step and CLI

- [x] 2.1 `pipeline/steps/voice.ts` + `pipeline/providers/elevenlabs.ts`: chunking consumes the resolved budget from config (`DIALOGUE_CHUNK_CHARS` stays as the legacy non-v4 fallback value); the dialogue-mode input hash includes the resolved budget so a budget change re-renders instead of silently skipping
- [x] 2.2 `pipeline/cli.ts`: `voice --mode` default flips to `dialogue`; `--redo <line-number>` in dialogue mode fails loudly with a message naming `--mode line` (no silent no-ops)

## 3. Master step: mode-aware segment plan

- [x] 3.1 `pipeline/steps/master.ts`: `buildSegmentPlan` reads the voice step's recorded mode — dialogue → chunk items, line → line items, absent → the legacy lines-first heuristic (back-compat with archived manifests)
- [x] 3.2 Unit-pin the trap: a stray done line item does NOT win over a completed dialogue render, and vice versa; legacy behavior unchanged when no mode is recorded

## 4. Tests and checks

- [x] 4.1 Offline-rig/unit pins (spec scenarios): default mode renders one chunk for a fitting script and records `mode: "dialogue"`; an over-budget script splits into the fewest sequential segments and stays resumable per segment; explicit dialogue redo regenerates the episode segment(s) only; line-mode redo of one line unchanged; cost estimate/gate unchanged
- [x] 4.2 `pnpm check` green (biome + tsc + unit + workers)

## 5. Staging verification (zero mutation)

- [x] 5.1 Clone the archived pigs manifest under a throwaway slug in a local `--state-dir`; run `voice` (new dialogue default — one segment under a throwaway bucket namespace), `master` (mode-aware plan picks the dialogue segment despite the real title's line history NOT being present in the clone — pin the recorded-mode path), and `qa` (first dialogue-mode QA pass) — record all outputs as evidence
- [x] 5.2 Owner listens to the verification render; then delete the throwaway bucket prefix and local state dir (the archived pigs state stays untouched throughout)

## 6. German dialogue-mode sample (unpublished, noindex)

- [x] 6.1 `localize the-three-little-pigs --lang de` → sheet + translation draft; owner quick pass; `--apply` writes the de draft (separate de manifest/namespace — the en title is untouched; nothing publishes)
- [x] 6.2 `script --lang de` → owner reviews/edits → `--apply` (calm-tone/cast validation on the German script)
- [x] 6.3 German cast: `cast set-voice` rows with `--lang de` (same provider voice IDs) + `cast set` per character
- [x] 6.4 `voice` (new dialogue default) → `master` → `qa` on the de episode; owner listens — the first German dialogue-mode audio, the `launch-german` production risk retired

## 7. Docs and validation

- [x] 7.1 `docs/owner-runbook.md` pipeline section: new default mode, the repair loop (dialogue re-roll vs `--mode line` per-line redo), the budget key, and the German-sample outcome
- [x] 7.2 `docs/spikes/pipeline-cli-first-title.md`: dated postscript recording the 2026-11-30 A/B (four renders, costs $0.7952, durations, the owner's verdict, staging restored sha256-verified, archive location)
- [x] 7.3 `docs/implementation-plan.md` §10: add the `add-dialogue-voice-default` change row
- [x] 7.4 `openspec validate add-dialogue-voice-default --strict` passes
