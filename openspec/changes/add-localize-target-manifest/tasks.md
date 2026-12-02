## 1. Pure manifest helper

- [ ] 1.1 Add `deriveTranslationManifest(origin, lang)` to `pipeline/io/manifest.ts` per design decision 1: clone, set `lang`, keep `storyId`/`storyType`/`overrides`/`rowIds`/`originLang` verbatim, keep only the `localize` step and the `localize:<lang>`/`localize:<lang>:generation` items, zero the cost ledger
- [ ] 1.2 Unit-test the helper in `tests/unit/` (new or beside `pipeline-localize-guard.test.ts`): fresh derive from a source-shaped manifest; derive after a post-apply origin manifest carries target `chapterI18nIds`; zeroed costs; origin manifest object not mutated

## 2. Apply creates/merges the target state

- [ ] 2.1 In `applyLocalization` (`pipeline/steps/localize.ts`): before any D1 write, read the existing target manifest and refuse loudly when its `storyId` differs from the origin's (design decision 4)
- [ ] 2.2 After the D1 writes and recap write succeed: when no target manifest exists, write `deriveTranslationManifest` output; when one exists, upsert only the `localize` step state and `localize:<lang>` item into it and write it back unchanged otherwise (design decision 3); origin-manifest recording stays as-is

## 3. Verification

- [ ] 3.1 Extend `tests/unit/pipeline-localize-guard.test.ts` (or a sibling): apply against an offline rig with no target manifest → target state exists, next-step `requireManifest(slug, lang)` succeeds, ids match the applied rows
- [ ] 3.2 Test re-apply with a target manifest that has later steps done → steps/costs preserved, only localize refreshed; and mismatched `storyId` → refusal before any D1 write
- [ ] 3.3 `pnpm check` + unit suite green; `openspec validate add-localize-target-manifest --strict`

## 4. Close-out

- [ ] 4.1 Append a status-log entry in `docs/status-log.md`; note that the hand-made hansel-and-gretel de manifest needs no migration (same shape, decision 5 cost posture)
