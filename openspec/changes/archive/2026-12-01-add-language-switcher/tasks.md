## 1. Link building

- [x] 1.1 Add a pure `otherLanguageLinks(current, versions)` returning `{ lang, name, href }[]`. It excludes the current language and disabled languages, and names each language in its own language.
- [x] 1.2 Unit-test it: excludes current, drops disabled, keeps order of `ENABLED_LANGUAGES`, and returns an empty list for a single version.

## 2. Header language control

- [x] 2.1 Add `nav.language` ("Language"/"Sprache") and `nav.allLanguages` ("All languages"/"Alle Sprachen") to `en.json`/`de.json`.
- [x] 2.2 Build `src/components/layout/LanguageSwitcher.tsx`: a server component, native `<details>`, short-code summary with an aria-label, the other languages' homes plus "All languages" → `/`.
- [x] 2.3 Render it in the `[lang]` layout header next to the bedtime control. Check bedtime remaps and the 320px header fit.

## 3. Same story in another language

- [x] 3.1 Add `story.alsoIn` ("Also in"/"Auch auf") to the messages.
- [x] 3.2 Build `src/components/story/OtherLanguages.tsx` from `storyVersionPaths(page.siblings, …)` via `otherLanguageLinks`. It renders nothing when empty.
- [x] 3.3 Render it on the tale/book page and the episode page (linking to the sibling story overview).

## 4. Chooser suggestion and bedtime default

- [x] 4.1 Add `chooser.continueIn` ("Continue in English →" / "Weiter auf Deutsch →") to `en.json`/`de.json`. Extend the chooser-copy unit test to require it for every enabled language.
- [x] 4.2 On `/`, render one hidden `data-suggest` line per enabled language (own-language copy, `lang` set) above the list, followed by a fixed inline reveal script. It reads `navigator.languages`, matches the first enabled primary subtag, unhides that line, and is try-wrapped.
- [x] 4.3 Extend `resolveBedtime(stored, localHour, prefersDark)` and the bootstrap with a try-wrapped `matchMedia('(prefers-color-scheme: dark)')`. Update the unit tests: dark + no choice → on; dark + "off" → off; light + 14:00 → off.
- [x] 4.4 Update the `globals.css` header comment and the DESIGN.md bedtime section to record the reversal of the "no prefers-color-scheme" decision.

## 5. Verification

- [x] 5.1 e2e: the control is present and keyboard-operable on home, catalog, tale and about pages in `en` and `de`; it lists the other language and "All languages"; and the links resolve.
- [x] 5.2 e2e: a single-language tale and chapter show no "Also in" line. The seed has no bilingual story, so the German jump (hansel-and-gretel en ↔ de) is verified on the deployed sites, and "no beta, no current, no disabled language" is pinned by the unit tests of `otherLanguageLinks` plus the published-only siblings query.
- [x] 5.3 e2e: switching writes no cookie and no `localStorage` key; `/` still shows the chooser; the header fits at 320px.
- [x] 5.4 e2e: a `de-DE` browser on `/` shows "Weiter auf Deutsch" and stays on `/`; an `fr-FR` browser shows no suggestion; JS disabled shows no suggestion; `/de` with an `en-US` browser is not redirected; `colorScheme: 'dark'` at 14:00 → bedtime; dark + stored "off" → daylight.
- [x] 5.5 Run lint (incl. Markdown), types, unit and e2e green. Deploy to staging, check it on a phone in light and bedtime mode, then dispatch the dark production deploy.

## 6. Docs

- [x] 6.1 Record the control in DESIGN.md (header composition) and `.impeccable/design.json`.
- [x] 6.2 Append a status entry to `docs/status-log.md`.
