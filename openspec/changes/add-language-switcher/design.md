## Context

The language lives only in the first URL segment. The `[lang]` layout renders the header: wordmark, Stories, Account and the bedtime toggle. Pages are ISR or static, and the layout cannot read the request path without opting into dynamic rendering, so it cannot know the current page's equivalent in another language.

Story pages already load `page.siblings`: the published versions from the published-only query layer, where beta is excluded. They map them through `storyVersionPaths()` for the hreflang cluster, and episode pages use the story's siblings. DESIGN.md asks for quiet chrome, plain SVG glyphs only, and bedtime remaps for every surface.

## Goals / Non-Goals

**Goals:**

- A way out of the current language on every page.
- A precise jump to the same story where one exists.
- Zero storage, zero guessing, no rendering-mode change.

**Non-Goals:**

- Remembering the language (an open owner decision).
- Precise equivalents for catalog, collection or info pages. They go to the other language's home; the header control covers them.
- Auto-suggesting a language from `Accept-Language`.

## Decisions

1. **The header control is a native `<details>`/`<summary>` disclosure, as a server component.**
   - The summary shows the current language's short code (`EN`/`DE`, 14px, Secondary-button styling like the bedtime control) with `aria-label` "Language: English".
   - The panel is a small hairline-bordered list (8px radius, Paper background):
     - other enabled languages: name in own language, `lang`/`hrefLang` set;
     - a hairline;
     - "All languages" → `/`.
   - There is no client JS, so it works on ISR pages and before hydration.
   - Alternatives considered:
     - A `<select>` with JS navigation (needs a script, and is poor without one).
     - A plain footer link only (undiscoverable for the wrong-language parent).
   - The header gets one more small element. On phones the bedtime control is already glyph-only, and the code is 2 letters, so the row still fits at 320px (checked in e2e).
2. **The header control links to each language's home, not the current page's equivalent.** The layout cannot know the path statically, and reading it would make every page dynamic.
3. **Story pages render `OtherLanguages`.**
   - It shows one line under the title meta: "Also in: Deutsch". The label is localized; each name is in its own language and linked to the sibling path from `storyVersionPaths(page.siblings, …)` minus the current language.
   - Episode pages link to the sibling story's overview, matching their hreflang. Chapter slugs are not aligned across languages.
   - It renders nothing when there are no other siblings.
   - Beta exclusion comes for free from the published-only siblings, as for hreflang. A unit test pins that the component never receives the current language and never a disabled one.
4. **Shared link builder.** A pure `otherLanguageLinks(current, versions)` in `src/lib/seo/alternates.ts` (or `src/lib/languages.ts`) returns `{ lang, name, href }[]` and is used by both components. It is unit-tested.
5. **Bedtime.** The panel uses the existing tonal classes inside `.bedtime-scope`; any new class gets its remap in `globals.css`.

## Risks / Trade-offs

- **With more languages the header list grows.** `<details>` scales to ~10 rows, which is fine for the plan's language roadmap.
- **An open `<details>` does not close on outside click without JS.** That's acceptable: navigation closes it. A tiny progressive-enhancement script is not worth the CSP/ISR care.
- **The precise jump exists only on story pages.** Elsewhere the visitor lands on the other home. This is an accepted trade-off for keeping pages static.
