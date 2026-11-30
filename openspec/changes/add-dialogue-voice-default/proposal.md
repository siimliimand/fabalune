## Why

The owner's 2026-11-30 listen test (four renders of the same script: line vs dialogue mode × v2/v3/v4 models) chose the **single-request Text-to-Dialogue render on `eleven_v4`** as the best-sounding narration. Dialogue mode is not "lines with context" — it is one continuous performed scene: the model chooses pacing, pauses, and character energy across the whole tale, which per-line generation cannot replicate. The pipeline still defaults to line-by-line TTS (the pre-v4 default), so every new tale would ship the lesser-sounding render. The experiment is recorded in `docs/spikes/pipeline-cli-first-title.md` (postscript added by this change) and cost $0.7952 to run.

## What Changes

- **Tale episodes default to dialogue mode**: `voice` renders a tale as ONE Text-to-Dialogue request when the script fits the provider's per-request limit (verified live on `eleven_v4`: 4,970 chars in a single request; the current hardcoded 2,000-char chunk budget forced 3 chunks on the old model and stays as the fallback for oversized scripts).
- The dialogue chunk budget becomes **model/config-aware** instead of the temporary code hack used in the experiment (the 10,000-char value was a local edit, reverted).
- **Line-by-line mode remains available** (`--mode line`) as the targeted-repair fallback: QA still names offending lines via word-level alignment; a line repair can regenerate the episode (one dialogue re-roll) or switch the episode to line mode and redo individual lines.
- The master step's segment-plan selection becomes **mode-aware** so a stray line item can never silently master over a dialogue render (today line items always win the plan).
- Spec alignment: the `content-pipeline` explicit-redo scenarios are restated for both modes (episode-segment redo in dialogue mode, per-line redo in line mode) and a new requirement pins the continuous-narration default; the retry, resume and cost requirements already hold at segment granularity and stay untouched.
- A **German dialogue-mode sample render** validates the new default for the German launch (the language Fabaluna will enter next; dialogue-mode German has never been heard). Sample only — nothing published, noindex posture untouched.

## Capabilities

### New Capabilities

(none — this change modifies the existing `content-pipeline` capability only)

### Modified Capabilities

- `content-pipeline`: voice generation defaults to a single continuous performance per tale episode with line-by-line kept as the specified repair mode; the explicit-redo scenarios are restated for both modes and a new requirement pins the default plus mode-consistent mastering.

## Impact

- `pipeline/steps/voice.ts` — default mode, chunking, manifest step-state records the completed mode.
- `pipeline/providers/elevenlabs.ts` + `pipeline/config.ts` — chunk budget becomes configuration (model-aware default).
- `pipeline/steps/master.ts` — mode-aware segment-plan selection.
- `src/lib/pipeline/` pure logic + tests — status/plan helpers if they expose mode; offline-rig and unit pins for the new default and plan precedence.
- Docs: `docs/spikes/pipeline-cli-first-title.md` postscript (the A/B evidence), `docs/owner-runbook.md` pipeline section (new default + repair loop), `docs/implementation-plan.md` §10 (change row).
- Cost: per-episode TTS cost unchanged (~$0.40 per 5-min tale at list rates — the experiment billed identical totals for both modes); the repair economics shift from per-line ($0.01) to per-episode ($0.40 re-roll) with line mode as the cheap-repair escape hatch.
- No web-app, D1, or R2 surface changes; staging published audio untouched.
