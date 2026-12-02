## 1. Page language and root layouts

- [x] 1.1 Move `src/app/page.tsx` and `src/app/dev/*` into a `src/app/(root)/` group with its own root layout (`<html lang="en">`); give each chooser entry its own `lang` attribute
- [x] 1.2 Turn `src/app/[lang]/layout.tsx` into a root layout rendering `<html lang={lang}>`/`<body>`; extract shared head content (favicon, globals.css) into one module used by both root layouts; update the decision-8 comment
- [x] 1.3 Test: server-rendered HTML of `/de`, `/de/geschichten` and a German story page declares `lang="de"`; `/` declares `en` and each entry its own language

## 2. Not-found pages

- [x] 2.1 `src/app/[lang]/not-found.tsx`: localized title and text, links to the language home and catalog, uses the language layout (header, footer, bedtime); EN/DE message keys
- [x] 2.2 `src/app/global-not-found.tsx` with `experimental.globalNotFound`: imports globals.css, includes the bedtime bootstrap, links to the language chooser
- [x] 2.3 Tests: unknown story slug under `/de` returns 404 with German copy and the two links; unknown top segment returns 404 linking to `/`; both carry noindex
- [x] 2.4 Verify the not-found paths on OpenNext: done on the local workerd preview via e2e (all three layers pass; no fallback needed) — repeat on staging once it deploys again

## 3. Bedtime without light leaks

- [x] 3.1 Remove static `viewport.themeColor`; emit `<meta name="theme-color">` in the language root layout; set it to `#14110d` in `BEDTIME_BOOTSTRAP_SCRIPT` and update it in `BedtimeToggle`; unit test the bootstrap string
- [x] 3.2 Turnstile theme follows `data-bedtime` (render with `dark`/`light`, re-render on toggle when no token is held) in `sign-in-form.tsx`
- [x] 3.3 Bedtime image treatment: `filter: brightness(0.7) saturate(0.7)` on images and the cover placeholder under `[data-bedtime="on"] .bedtime-scope`, no transition

## 4. Contrast

- [x] 4.1 Delete the `.bedtime-scope { opacity: 0.88 }` rule; re-derive the remap table as final rendered colours (composited at 0.88 over `#14110d`)
- [x] 4.2 Raise failing values: bedtime muted text to ≥4.5:1 on `#14110d`/`#1b1712`/`#1f1a15`; bedtime play-control boundary ≥3:1; daylight idle heart → neutral-500; tonight's-card secondary text → ≥4.5:1 on Paper Warm
- [x] 4.3 Contrast check over the token table (unit test) covering text pairs (4.5:1) and non-text pairs (3:1) in both presentations; wire into `pnpm test`
- [x] 4.4 Visible focus indicator ≥3:1 on dark selects and buttons in bedtime — verified, not restyled: the platform ring stays visible (DESIGN.md forbids overriding focus)

## 5. Touch targets and layout

- [x] 5.1 Header nav links, language switcher and bedtime control: 44×44 px activation area without moving the text
- [x] 5.2 Breadcrumb, "Also in …" and footer links: 44 px targets or spacing; add top margin between cover and "Also in …"
- [x] 5.3 Favorite (heart) button: 44 px box, moved onto the title row, accessible label kept
- [x] 5.4 Desktop 2-column grids (home other-stories, catalog): no orphaned last card (span full width or single-column final row)
- [x] 5.5 Reading measure: story summary and about-page paragraphs capped at `max-w-prose`
- [x] 5.6 Playwright check at 390×844: every link/control outside story prose measures ≥44 px or meets the spacing rule

## 6. Home page and catalog

- [x] 6.1 `home.tagline` message (EN, DE) rendered above "Tonight's story"; owner sign-off on wording, Sandmann on German
- [x] 6.2 Catalog page passes published count and present story types to `catalog-browser.tsx`; filters hidden below `CATALOG_FILTER_MIN = 20`
- [x] 6.3 Type options and the catalog subtitle mention only present types (new message keys; EN, DE)
- [x] 6.4 Empty filter result shows "nothing matches" and a "Clear filters" button that resets all filters
- [x] 6.5 Tests for 6.2–6.4 (small catalog, tales-only wording, empty result + clear)

## 7. Copy

- [x] 7.1 German age string → `"{min}–{max} Jahre"` (and any other `Ab … Jahren` occurrences)
- [x] 7.2 Disclosure names the editor once when they are also the reviewer: "edited and reviewed by {name}" (owner decision B; the reviewer clause stays when the people differ)
- [x] 7.3 One details order everywhere (`type · ages · length`): align the tonight's card in `src/app/[lang]/page.tsx` with `StoryCard`

## 8. Covers and DESIGN.md

- [x] 8.1 `CoverThumb` placeholder: flat borderless Hairline-tone tile (`bg-neutral-200`), title in the system face in Ink Secondary; no gradient, serif or text shadow; contrast ≥4.5:1
- [x] 8.2 DESIGN.md: add the Cover Rule (sanctioned image surface, sizes, bedtime treatment, placeholder, alt text), point the "no imagery" Don't at it, add `#7d312a` to the palette and sidecar; describe the baked-in palette dimming replacing the opacity layer
- [x] 8.3 Record the deferred cover-text question (design.md Open Questions) in `docs/status-log.md` as an open owner decision

## 9. Verification

- [x] 9.1 `pnpm check` (typecheck, lint, tests, edge-runtime, bundle-size) and build green
- [x] 9.2 (local workerd preview — staging is red from the swept commit 41161e0) impeccable detect on `/en`, `/de`, a story, sign-in and a 404 at 390×844 and 1440×900, daylight and bedtime; no contrast findings; screenshots before/after for the owner
- [ ] 9.3 After deploy: re-run `/impeccable critique` on the site and append the result to `docs/status-log.md`
