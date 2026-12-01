## 1. Link building

- [ ] 1.1 Add a pure `otherLanguageLinks(current, versions)` returning `{ lang, name, href }[]`. It excludes the current language and disabled languages, and names each language in its own language.
- [ ] 1.2 Unit-test it: excludes current, drops disabled, keeps order of `ENABLED_LANGUAGES`, and returns an empty list for a single version.

## 2. Header language control

- [ ] 2.1 Add `nav.language` ("Language"/"Sprache") and `nav.allLanguages` ("All languages"/"Alle Sprachen") to `en.json`/`de.json`.
- [ ] 2.2 Build `src/components/layout/LanguageSwitcher.tsx`: a server component, native `<details>`, short-code summary with an aria-label, the other languages' homes plus "All languages" → `/`.
- [ ] 2.3 Render it in the `[lang]` layout header next to the bedtime control. Check bedtime remaps and the 320px header fit.

## 3. Same story in another language

- [ ] 3.1 Add `story.alsoIn` ("Also in"/"Auch auf") to the messages.
- [ ] 3.2 Build `src/components/story/OtherLanguages.tsx` from `storyVersionPaths(page.siblings, …)` via `otherLanguageLinks`. It renders nothing when empty.
- [ ] 3.3 Render it on the tale/book page and the episode page (linking to the sibling story overview).

## 4. Verification

- [ ] 4.1 e2e: the control is present and keyboard-operable on home, catalog, tale and about pages in `en` and `de`; it lists the other language and "All languages"; and the links resolve.
- [ ] 4.2 e2e: "Also in" on a bilingual seed tale goes to the German slug; a single-language tale shows none; a beta sibling is not offered (seed fixture or unit pin).
- [ ] 4.3 e2e: switching writes no cookie and no `localStorage` key; `/` still shows the chooser; the header fits at 320px.
- [ ] 4.4 Run lint (incl. Markdown), types, unit and e2e green. Deploy to staging, check it on a phone in light and bedtime mode, then dispatch the dark production deploy.

## 5. Docs

- [ ] 5.1 Record the control in DESIGN.md (header composition) and `.impeccable/design.json`.
- [ ] 5.2 Append a status entry to `docs/status-log.md`.
