## Context

The 2026-12-02 whole-site critique (`.impeccable/critique/2026-12-02T14-48-37Z__src-app.md`) scored the live site 26/40. Its findings were checked against source and the live HTML:

- `src/app/layout.tsx:56` declares `themeColor: "#ffffff"` and `:65` hard-codes `<html lang="en">`; `src/app/[lang]/layout.tsx` documents that "the root layout owns `<html lang>`; this layout must not restructure it" (add-story-pages decision 8). There is no `not-found` file anywhere, so 404s render Next's default page (English, white, no navigation).
- Bedtime dims the whole `[lang]` column with `[data-bedtime="on"] .bedtime-scope { opacity: 0.88 }` on top of the remap table in `globals.css`. The opacity pulls `text-neutral-500` (→ #8d8275) to ~4.1:1 and `text-neutral-400` (→ #7a7062) to ~3.3:1, and leaves cover images nearly full-bright.
- `src/app/[lang]/signin/sign-in-form.tsx:220` renders Turnstile with `data-theme="light"`.
- The catalog browser (`src/components/story/catalog-browser.tsx`) keeps filters in client state only; five filter controls are shown for eight near-identical tales.
- DESIGN.md says "no imagery"; covers shipped with add-story-covers, and the placeholder in `CoverThumb.tsx` uses a gradient, a serif face and a text shadow.

The owner reconfirmed that covers stay above the player on story pages on every device (decision of 2026-12-02), and chose to keep covers and document them with a Cover Rule.

## Goals / Non-Goals

**Goals:**

- Bedtime presentation with no element brighter than the bedtime palette, including the browser chrome, third-party widget and error pages.
- Correct document language on every page, server-rendered.
- WCAG 2.2 AA contrast and 44 px touch targets across public pages in both presentations.
- A catalog and home page that fit an 8-story catalog without lying about books.
- DESIGN.md describes what ships.

**Non-Goals:**

- Moving the player above the cover (rejected by the owner).
- Removing the title and `fabaluna.com` author line baked into cover images (pipeline change; see Open Questions).
- Any pricing/plan messaging on the home page (Stage 2 concern, `add-subscription-checkout`).
- A new visual world or new type sizes.

## Decisions

### 1. `<html lang>` via multiple root layouts

`src/app/[lang]/layout.tsx` becomes a root layout that renders `<html lang={lang}>`, the head (favicon, theme-colour tag), `<body>` and the pre-paint bedtime bootstrap. It does **not** validate the segment: a root layout's own `notFound()` falls past every not-found boundary to the framework default (found on a local production build: `/xx/foo` and `/nothing-here` rendered Next's default 404). Validation and the site chrome (header, footer, analytics beacon) move one level down into a route group, `src/app/[lang]/(site)/layout.tsx`, which holds every page of the language (`(site)/page.tsx`, `about`, `account`, `[section]`, …). Route handlers (`podcast.xml`, `sitemap.xml`, `unsubscribe`) stay beside it. The language chooser (`src/app/page.tsx`) and `src/app/dev/*` move into a `(root)` group with their own root layout declaring `lang="en"`; each chooser entry already carries its own `lang` attribute. Shared `generateMetadata` content moves to `src/lib/seo/root-metadata.ts`. This supersedes add-story-pages decision 8's "root layout owns `<html lang>`; `[lang]` validates".

_Alternatives:_ setting `lang` from the bedtime bootstrap on the client — rejected, the spec requires it in the server-rendered HTML. A `lang` attribute on the `.bedtime-scope` div only — rejected, the document language would still be English.

_Consequence:_ navigating between `/` and `/en` becomes a full page load (different root layouts). Acceptable: the chooser is a one-time entry page.

### 2. Not-found pages: three layers, and a client fallback for bedtime

- `[lang]/(site)/not-found.tsx`: every `notFound()` raised by a page (unknown story, unknown section, a book's missing episode) renders inside the site chrome, in the language of the address. It links to the language home and catalog (`NotFoundBody`).
- `[lang]/not-found.tsx`: the site layout's own `notFound()` for an invalid language segment (`/xx/…`, `/nothing-here`) is caught here: the same text in the default language, without header and footer.
- `src/app/global-not-found.tsx` (`experimental.globalNotFound`): URLs that match no route. A complete document that imports `globals.css`, includes the bedtime bootstrap and the theme-colour tag, links to the language chooser. Written in English (it cannot know a language). Next adds `noindex` to all 404 responses.

**Finding from the local production build:** a `notFound()` raised during a dynamic render is delivered as an _error shell_ (`<html id="__next_error__">`, empty body) that the browser renders from the RSC payload; inline `<script>` tags inserted that way never execute, so the pre-paint bedtime bootstrap does not run. Both `NotFoundBody` users therefore include a small client component, `BedtimeSync`, that applies the same decision (`applyBedtimeFromDevice`, sharing `resolveBedtime`) in a layout effect. Only `global-not-found` (a real server-rendered document) gets the bootstrap before first paint. The empty white shell can paint for the moment between response and hydration; this residual flash is accepted and recorded (see Risks).

_Verified:_ a real-browser check against the local build (`/de/geschichten/nope` → German 404 inside the header and footer; `/xx/foo` → English 404; unmatched → global page).

### 3. Theme colour follows bedtime

Remove the static `viewport.themeColor`. Emit one `<meta name="theme-color">` per language root layout with the daylight value; the existing pre-paint bootstrap (`BEDTIME_BOOTSTRAP_SCRIPT` in `src/lib/player/bedtime.ts`) sets its `content` to the bedtime background `#14110d` in the same synchronous step that sets `data-bedtime`, and `BedtimeToggle` updates it on every switch. The manifest's `theme_color` stays daylight (installed-app splash; no bedtime signal there).

### 4. Bedtime dimming baked into the palette; image treatment

Delete the `.bedtime-scope { opacity: 0.88 }` rule. Re-derive every value in the remap table as its final rendered colour (old value composited at 0.88 over `#14110d`), then raise the ones that fail: `text-neutral-500` → #978d81 and `text-neutral-400` → #8c8275 (≥4.5:1 on every bedtime surface), amber-800 → #a8895a, and the edges `border-neutral-500` / `border-neutral-900` (fields, selects, the play circle) → #70675c (≥3:1). `img` under `[data-bedtime="on"] .bedtime-scope` gets `filter: brightness(0.7) saturate(0.7)`, instantly (DESIGN.md bans motion curves). Daylight: the idle heart moves from neutral-400 (2.5:1) to neutral-500; text fields and selects take `border-neutral-500` (4.7:1; a 1.5:1 hairline cannot identify a field, WCAG 1.4.11); the tonight card's `text-neutral-500` labels take #525252 on Paper Warm (4.4:1 → 7.3:1). The platform focus ring is kept: DESIGN.md forbids restyling it, and a real-browser check showed it stays visible on the dark selects.

`tests/unit/contrast.test.ts` reads the remap table from `globals.css` and fails if any text pair drops under 4.5:1, any control edge under 3:1, or if an opacity layer returns.

_Alternative:_ keep opacity and brighten text under it — rejected, opacity also dims borders and focus rings unpredictably and makes the remap table lie about the rendered colour.

### 5. Turnstile follows bedtime

The widget keeps implicit rendering. A fixed inline script right after the `.cf-turnstile` div (run while the page is parsed, before `api.js` scans) sets `data-theme="dark"` when `data-bedtime="on"`; the div keeps `data-theme="light"` otherwise. Not `auto`: `auto` follows the OS, not Fabaluna's bedtime choice. _Limitation:_ switching bedtime on while the sign-in page is open changes the widget at the next load (explicit re-rendering would need the widget API, which cannot be exercised without a live site key). The sign-in CSP already allows inline scripts.

### 6. Touch targets without changing the look

Header, breadcrumb, footer, "Also in …", collection and policy links get `inline-flex min-h-11 items-center` (the containing lines become flex rows), so the hit area grows while text positions stay. Story prose links are exempt (spec). The favorite (heart) button already has a 44 px box and an aria label; it moves onto the title's row (right-aligned) instead of floating alone beside the breadcrumb.

### 7. Catalog fits its size

The server page passes the published count and the set of present story types to `catalog-browser.tsx`. A constant `CATALOG_FILTER_MIN = 20` gates the filter UI. Type options and the subtitle string are chosen from present types (new message keys per combination). The empty-result state gets a "Clear filters" button that resets client state. Nothing reads `searchParams` (statically rendered route).

### 8. Home page line and copy fixes

A new message key `home.tagline` per language, rendered above "Tonight's story" in 14 px Ink Secondary. German age string becomes `"{min}–{max} Jahre"`. The "How we edit" link takes its own 44 px line. When the editor and the native reviewer are the same person (today: Sandman for English, Sandmann for German), the disclosure names them once in a merged clause — "…retold with AI, edited and reviewed by {name}." / „…neu erzählt mit KI, redigiert und geprüft von {name}." (owner decision B, 2026-12-02). Both facts stay visible; different people keep the separate "Reviewed by" clause. Dropping the reviewer clause was rejected: it is the visible trace of the native sign-off. Details use one order everywhere: length first (`~6 min · Tale · Ages 4–8`), the order the story page and the tonight card already follow because "is this the right length for tonight" is the question (refine-bedtime-ritual 3.5); `StoryCard` and the catalog entries are aligned to it.

### 9. DESIGN.md Cover Rule

Add a named rule: covers are the one sanctioned image surface; sizes (listing thumbnail, tonight's card, story page full column width above the player); bedtime treatment (decision 4); placeholder is a flat, borderless tile in the Hairline tone (`bg-neutral-200`; a bordered tile reads as a card inside the card, found by the detector) with the title in the system face in Ink Secondary — no gradient, serif or shadow (Paper Warm stays reserved for the tonight card by the Sanctioned Warmth Rule); alt text required. Add `#7d312a` (bedtime pressed destructive) to the palette and sidecar. Update the "Don't decorate content surfaces with imagery" line to point at the rule.

## Risks / Trade-offs

- [Two root layouts duplicate `<head>` content] → one shared module imported by both; a test asserts both emit favicon and stylesheet.
- [`globalNotFound` experimental on OpenNext/Workers] → e2e on the workerd preview and a staging check before production; if it fails, a `not-found.tsx` in the `(root)` group plus a catch-all route that calls `notFound()`.
- [Matched-route 404s arrive as an error shell, so a white frame can show until hydration] → `BedtimeSync` applies bedtime in a layout effect; the empty shell is white for the moment between response and hydration. Accepted; recorded in docs/status-log.md.
- [Re-deriving the bedtime ladder shifts its look slightly] → before/after screenshots at 390×844 in bedtime on home, story and sign-in; owner eyeballs before deploy.
- [Turnstile re-render could reset a solved challenge mid-toggle] → only re-render when no token is held; otherwise apply on the next render.
- [Hiding filters below 20 stories] → the threshold is a single constant; when the catalog crosses it the filters appear without code changes.

## Migration Plan

Code-only. Deploy to staging, run the critique checks (detector on `/en`, `/de`, a story, sign-in, a 404, at 390×844 and 1440×900, in daylight and bedtime), then production with the C13 launch deploy. Rollback is a redeploy of the previous build; no data changes.

## Open Questions

- ~~Reviewer line when reviewer = editor~~ — **decided 2026-12-02: merge (B)**, see decision 8. The English reviewer is Sandman, the German reviewer Sandmann (confirmed by the owner; matches the published pages).

- ~~Baked titles and the `fabaluna.com` author line in covers~~ — **decided 2026-12-02: keep as is** (owner's choice). Covers stay painted with their title and author line; no text-free rendition.
- ~~Tagline wording~~ — **decided 2026-12-02**: EN "Classic bedtime stories for children, retold and read aloud — reviewed by people, narrated by AI voices." DE „Klassische Gutenachtgeschichten für Kinder, neu erzählt und vorgelesen – von Menschen geprüft, mit KI-Stimmen gesprochen." (German wording for Sandmann to confirm in review).
