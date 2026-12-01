## Why

Once a visitor picks a language on the chooser, the site offers no way to change it. Nothing in `/en/...` or `/de/...` links to another language or back to `/`, and the wordmark goes to the current language's home. A parent who lands on the wrong language, or a bilingual family, has to edit the address bar.

With German live next to English, and the hreflang clusters already knowing each story's other versions, this gap is visible now. It should close before the launch deploy (`launch-free-mvp` 5.2).

## What Changes

- **A language control in the site header** on every page of the language tree. It shows the current language and opens a short list:
  - the other enabled languages, each named in its own language and linked to that language's home;
  - "All languages", linked to the chooser at `/`.

  The control works without client scripts.
- **"Also in …" on story pages.** A tale page, book overview and chapter page links to the same story in each other language where a published, reviewed version exists. These are the same versions the page already declares as alternate-language links. Beta versions are not offered.
- **The chooser suggests the browser's language without redirecting.**
  - On `/`, the device's preferred languages are read on the device. The first one that matches an enabled language gets a highlighted "Continue in …" link above the list, written in that language (for example "Weiter auf Deutsch →").
  - There is no redirect and no server-side `Accept-Language` reading.
  - Crawlers and visitors without scripts see the plain chooser.
  - Pages under `/<lang>/…` never second-guess the address.
- **Nothing is stored.** The language stays in the address only: no cookie, no device storage. Pages keep their static/ISR rendering.
- **Bedtime follows the device's dark setting.** A listener who never chose a mode gets bedtime mode when the device prefers a dark appearance OR during the 19:00–06:00 evening window. An explicit choice still always wins. This reverses the recorded "no prefers-color-scheme" decision (DESIGN.md, `globals.css`).
- **DESIGN.md** records the control (header placement, its quiet styling, and the bedtime-mode remap).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `player`: **Bedtime preference remembered.** The no-choice default also follows the device's dark-appearance preference.
- `localization`:
  - **Language chooser.** "MUST NOT infer the visitor's language" becomes "may suggest the device's language, MUST NOT redirect".
  - **ADDED: Language switcher.** Every public page of a language offers the other enabled languages and the chooser.
  - **ADDED: Same story in another language.** Story pages link to their published, reviewed versions in other languages.

## Impact

- **Code:**
  - A new `src/components/layout/LanguageSwitcher.tsx` (server component, native disclosure), rendered in the `src/app/[lang]/layout.tsx` header.
  - A new `src/components/story/OtherLanguages.tsx`, used by `src/app/[lang]/[section]/[slug]/page.tsx` and `[episode]/page.tsx`, built from `page.siblings` via the existing `storyVersionPaths`.
  - `src/messages/*.json`: `nav.language`, `nav.allLanguages`, `story.alsoIn`, `chooser.continueIn`.
- `src/app/page.tsx`: hidden per-language suggestion lines plus a fixed inline script that reveals the matching one.
- `src/lib/player/bedtime.ts`: `resolveBedtime` and the bootstrap gain the `prefers-color-scheme: dark` input.
- `src/app/globals.css`: the comment and decision updated.
- **Data, caching and dependencies:** no data change (siblings are already loaded for hreflang), no new cache tags, no dependency, no CSP change.
- **Tests:**
  - Unit: switcher and sibling link building.
  - e2e: switcher present on home, catalog, tale and info pages and keyboard-operable; "Also in Deutsch" on the bilingual seed tale goes to the German slug; a beta sibling is not offered; no cookie or storage write.
  - The device matrix covers the control at phone width.
  - Unit: `resolveBedtime` with the dark-preference input.
  - e2e: the chooser with a `de-DE` browser shows "Weiter auf Deutsch" and stays on `/`; with JS disabled, there is no suggestion; dark color scheme at 14:00 → bedtime; dark scheme + stored "off" → daylight.
- **Docs:** DESIGN.md + `.impeccable/design.json`, and the `localization` spec on archive.
