## Why

Applying a translation (`pipeline localize <slug> --lang <lang> --apply`) writes the target-language D1 rows but leaves no pipeline state for the (story, target language). Every later step for that translation — `script`, `cast set`, `voice`, `master`, `publish` — refuses with "No pipeline state", and the owner must hand-clone the origin manifest (done once already for the German hansel-and-gretel sample; error-prone because the clone must carry the exact predetermined row ids or later writes duplicate rows). The gap is recorded in `docs/spikes/dialogue-default-verification.md`, the archived `add-dialogue-voice-default` design, and `docs/status-log.md` as "a follow-up change should own this". It becomes blocking the moment a second translation enters production.

## What Changes

- The localize `--apply` step creates the target-language pipeline state document as part of applying the translation, so subsequent steps for that (story, language) run directly.
- The created state shares the origin's story and row identity (the ids already written by apply), carries the localize step/items as done, and starts with a clean per-language cost ledger.
- Re-running `--apply` stays idempotent: the state is created once and refreshed, never duplicated.

## Capabilities

### New Capabilities

### Modified Capabilities

- `content-pipeline`: ADD a requirement that after a translation is applied for a language, the pipeline's state for that story-language exists so subsequent steps for it can run without manual state setup, carrying the same story and row identity as the applied rows.

## Impact

- `pipeline/steps/localize.ts` (`applyLocalization`, possibly `runLocalize`).
- `pipeline/io/manifest.ts` (a small helper for deriving the target-language state from the origin's).
- Tests: unit tests around manifest creation and an apply-then-next-step flow.
- No schema or site-side changes; no migration. The hand-made de manifest for hansel-and-gretel remains valid (same shape the new code produces).
