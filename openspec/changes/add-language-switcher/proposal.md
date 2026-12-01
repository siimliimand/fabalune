## Why

Once a visitor picks a language on the chooser, the site offers no way to change it. Nothing in `/en/...` or `/de/...` links to another language or back to `/`, and the wordmark goes to the current language's home. A parent who lands on the wrong language, or a bilingual family, has to edit the address bar.

With German live next to English, and the hreflang clusters already knowing each story's other versions, this gap is visible now. It should close before the launch deploy (`launch-free-mvp` 5.2).

## What Changes

- **A language control in the site header** on every page of the language tree. It shows the current language and opens a short list:
  - the other enabled languages, each named in its own language and linked to that language's home;
  - "All languages", linked to the chooser at `/`.

  The control works without client scripts.
- **"Also in …" on story pages.** A tale page, book overview and chapter page links to the same story in each other language where a published, reviewed version exists. These are the same versions the page already declares as alternate-language links. Beta versions are not offered.
- **Nothing is stored or guessed.** The language stays in the address only: no cookie, no device storage, no redirect, no `Accept-Language` reading. Pages keep their static/ISR rendering.
- **DESIGN.md** records the control (header placement, its quiet styling, and the bedtime-mode remap).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `localization`:
  - **ADDED: Language switcher.** Every public page of a language offers the other enabled languages and the chooser.
  - **ADDED: Same story in another language.** Story pages link to their published, reviewed versions in other languages.

## Impact

- **Code:**
  - A new `src/components/layout/LanguageSwitcher.tsx` (server component, native disclosure), rendered in the `src/app/[lang]/layout.tsx` header.
  - A new `src/components/story/OtherLanguages.tsx`, used by `src/app/[lang]/[section]/[slug]/page.tsx` and `[episode]/page.tsx`, built from `page.siblings` via the existing `storyVersionPaths`.
  - `src/messages/*.json`: `nav.language`, `nav.allLanguages`, `story.alsoIn`.
- **Data, caching and dependencies:** no data change (siblings are already loaded for hreflang), no new cache tags, no dependency, no CSP change.
- **Tests:**
  - Unit: switcher and sibling link building.
  - e2e: switcher present on home, catalog, tale and info pages and keyboard-operable; "Also in Deutsch" on the bilingual seed tale goes to the German slug; a beta sibling is not offered; no cookie or storage write.
  - The device matrix covers the control at phone width.
- **Docs:** DESIGN.md + `.impeccable/design.json`, and the `localization` spec on archive.
