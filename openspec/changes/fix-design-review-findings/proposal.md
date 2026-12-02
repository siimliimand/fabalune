## Why

The 2026-12-02 whole-site design critique (`.impeccable/critique/2026-12-02T14-48-37Z__src-app.md`, 26/40) found that the bedtime promise ("no bright elements") leaks light in four places, that every German page declares itself English, that several texts and controls fall below the WCAG 2.2 AA target confirmed in PRODUCT.md, and that DESIGN.md no longer describes the covers the site now ships. These are launch-sweep quality problems (C13 task 5.3): they should be fixed before the site goes public, not after.

## What Changes

- **Bedtime without light leaks.** In bedtime mode, cover images are dimmed and desaturated; the browser's own interface colour follows bedtime; the sign-in human-check widget renders dark; the "page not found" page follows bedtime.
- **Localized not-found page.** Unknown addresses under a language render a page in that language with the site header, footer and a way back to the home page and catalog, instead of the framework's English white default.
- **Page language declared.** Every page declares the language of its content (`/de/…` is German), not a fixed English.
- **Contrast and touch targets (new `accessibility` capability).** Text meets 4.5:1 (including the mandatory "Narrated by AI voices" label in bedtime); meaningful icons and control boundaries meet 3:1; links and controls in the header, breadcrumb, footer and inline story links get a 44×44 px touch area. Bedtime dimming moves from a page-wide opacity layer into the bedtime colours themselves.
- **Home page says what Fabaluna is.** A language home page carries one line, in that language, stating what the site is, above tonight's story.
- **Catalog fits its size.** Filters are hidden while a language's catalog is small; an empty filter result offers a one-tap "clear filters"; the catalog's wording and type filter only mention story types that exist in that language.
- **Copy and layout fixes (no spec change).** German age string, editor and reviewer named once when they are the same person, one order for story details on every card, spacing above "Also in …", labelled favorite (heart) button placed with the title, no orphaned last card on desktop, reading measure ≤ ~75 characters on the about page and story summary.
- **DESIGN.md Cover Rule.** Covers become the one sanctioned image surface, with sizes, bedtime treatment and a flat placeholder (no gradient, serif or text shadow); off-palette `#7d312a` is added to the palette.
- **Not changed:** the cover stays above the player on story pages, on every device (owner decision 2026-12-02, reconfirmed). Titles and the `fabaluna.com` author line painted into cover images stay (owner decision 2026-12-02).

## Capabilities

### New Capabilities

- `accessibility`: site-wide text contrast, non-text contrast and touch-target size, in daylight and bedtime.

### Modified Capabilities

- `player`: "Bedtime mode" now names the surfaces that must follow it (images, browser interface colour, embedded widgets, error pages).
- `localization`: adds "Page language declared" and "Localized not-found page".
- `content-catalog`: "Home page" gains the what-is-Fabaluna line; "Catalog browsing" gains size-dependent filters, a clear-filters action on empty results, and type-aware wording/filtering.

## Impact

- `src/app/layout.tsx`, `src/app/[lang]/layout.tsx` (root `<html lang>`, theme colour), a new `src/app/[lang]/not-found.tsx` (and a root not-found for addresses outside any language).
- `src/lib/player/bedtime.ts` bootstrap and `BedtimeToggle` (theme-color switching).
- `src/app/globals.css` bedtime remap table (opacity removed, colours re-derived, image treatment).
- `src/app/[lang]/signin/sign-in-form.tsx` (Turnstile theme).
- `src/components/story/CoverThumb.tsx`, `StoryCard.tsx`, `src/app/[lang]/page.tsx`, `src/app/[lang]/[section]/…` (catalog browser, story page), header/footer/breadcrumb components.
- `src/messages/en.json`, `src/messages/de.json` (new strings; German age string).
- `DESIGN.md` and its sidecar (Cover Rule, palette).
- No data model, API, pipeline or dependency changes. Pages are statically rendered: the not-found and catalog changes must not read `searchParams` in the ISR pass.
