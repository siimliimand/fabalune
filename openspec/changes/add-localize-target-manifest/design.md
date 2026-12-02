## Context

`pipeline localize <slug> --lang <lang> --apply` (`pipeline/steps/localize.ts`, `applyLocalization`) writes the target-language D1 rows — `story_i18n`, `chapters`, `chapter_i18n` — using predetermined row ids derived from the **origin** manifest (the CLI loads `requireManifest(io, slug, "en")` only). It records the `localize:<lang>` item and `localize` step state into the origin manifest and returns. No state document is created for the (story, target language), so every later step for the translation dies in `requireManifest` with "No pipeline state".

This happened once in practice: the German hansel-and-gretel sample needed a hand-made de manifest (clone of en, `lang: "de"`, verbatim `rowIds`, only the localize step/items carried, fresh cost ledger). That manual recipe is the validated shape — this change turns it into code. Evidence: `docs/spikes/dialogue-default-verification.md` (observation 2), `add-dialogue-voice-default` design note 2, `docs/status-log.md` 2026-11-30.

One subtlety makes the verbatim-ids recipe correct rather than lucky: during the chapter loop, `ensureChapterIds(manifest.rowIds, …)` mutates the origin manifest's `rowIds` in memory, so after apply the origin manifest already contains the target-language `chapterI18nIds`. A target manifest derived from that post-apply origin manifest carries exactly the ids of the rows just written.

## Goals / Non-Goals

**Goals:**

- After `localize --apply`, subsequent steps for the target language (`script`, `cast set`, `voice`, `master`, `publish`) run directly.
- The target state shares the story and row identity of the applied rows (no new ids).
- Re-running `--apply` stays safe: an existing target state is preserved, never clobbered or duplicated.
- The hand-made hansel-and-gretel de manifest stays valid without migration.

**Non-Goals:**

- No state creation at generation time (`localize` without `--apply`) — until apply, nothing exists in D1 for the language.
- No per-language cast, review states, or site enablement — C17 (`add-localization-workflow`) / C18 scope.
- No backfill command — the one hand-made manifest already exists.
- No change to how the origin manifest records the localize step (status-report behavior for the origin is unchanged).

## Decisions

1. **Derive, don't generate.** The target state is derived from the post-apply origin manifest, not built via `createManifest` (which mints fresh ULIDs — wrong: the D1 rows already exist with ids derived from the origin). Pure helper `deriveTranslationManifest(origin, lang)` in `pipeline/io/manifest.ts`, following the file's existing pure-mutation-helper pattern: clone, set `lang`, keep `storyId`/`storyType`/`overrides`/`rowIds` verbatim, keep `originLang` from the origin, keep only the `localize` step state and the `localize:<lang>` / `localize:<lang>:generation` items, zero the cost ledger. Alternative rejected: extending `createManifest` with an ids-from-elsewhere mode — two constructors invite drift; one derivation function states the invariant in one place.

2. **Create inside `applyLocalization`, after the D1 writes succeed.** The invariant becomes "applied ⇒ state exists", and the state never describes rows that were not written. The CLI stays thin. Alternative rejected: creating in `runLocalize`/CLI — leaks step internals into the command layer and breaks the invariant if any other caller applies a draft.

3. **Re-apply merges, first apply creates.** If no target state exists, write the derived one. If one exists, upsert only the `localize` step state and the `localize:<lang>` item into it and leave steps, items, costs and `rowIds` untouched — a later `--apply` that fixes a typo in the title must not reset completed script/voice/master work.

4. **Identity guard before any write.** If a target state already exists with a different `storyId` (e.g. a stale state from a re-sourced story), `applyLocalization` refuses loudly before touching D1. Mirrors the publish language precondition pattern (refuse before write, name the fix).

5. **Cost ledger stays zero on the target state.** The sheet+translation generation cost was already recorded once on the origin manifest where it was paid; duplicating it on the target would double-count in the status report (and the hand-made precedent zeroed it).

## Risks / Trade-offs

- [Stale target state with mismatched `storyId` silently corrupts rows] → Decision 4 refuses loudly before any write.
- [Re-apply resets downstream progress] → Decision 3 merges into an existing state and never resets other steps.
- [Row-id drift between origin and an existing hand-made target state] → on re-apply the existing state's `rowIds` are kept as-is (decision 3); the hansel-and-gretel ids were cloned from the same origin manifest, so they match — and any mismatch would surface as the identity guard, not as duplicates.
- [Status report shows the localize step on both origin and target states] → accepted; both documents genuinely have a completed localize step, each with its own ladder view.

## Migration Plan

No schema change, no data migration. The change is code-only; the existing hand-made de manifest is already the shape this code produces (verified during the German sample). Rollback: revert the commit — target states created meanwhile are ordinary state documents that remain readable by the old code.

## Open Questions

None. Decisions A–G and the roadmap position (pre-C17, non-blocking for C13) are already settled.
