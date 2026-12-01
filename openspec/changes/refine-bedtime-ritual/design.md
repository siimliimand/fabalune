## Context

The public tree (C06 `add-story-pages`, C07 `add-audio-player`) follows DESIGN.md's "Night Shelf" rules closely. The 2026-12-01 critique (26/40, `.impeccable/critique/2026-12-01T08-43-40Z__src-app-lang.md`) found the flow, not the craft, at fault.

Relevant facts in the code today:

- **Home.** The tonight card (`src/app/[lang]/page.tsx`) renders a "Listen" `<Link>` to the story page. `getHomePage` (`src/lib/stories.ts`) carries no audio for tonight's story.
- **Bedtime mode.**
  - The bootstrap (`src/lib/player/bedtime.ts`) sets `[data-bedtime="on"]` only when `fab:bedtime === "on"`.
  - `storeBedtime(false)` already writes `"off"`, so an explicit daylight choice is already distinguishable from "never chose".
  - The bootstrap runs only in the `[lang]` layout, not on the root chooser (`src/app/page.tsx`).
  - `BedtimeToggle` is rendered only under a `Player`.
- **Player** (`src/components/player/Player.tsx`).
  - It shows `formatTime(currentTime) / formatTime(duration)`, so "0:00 / 0:00" until metadata loads, with `preload="none"` (the Text first requirement).
  - Natural end goes through `decideEndOfEpisode` (`src/lib/player/autoplay.ts`). A tale (`nextHref === null`) just stops.
- **Lengths.**
  - Every listing's `totalMinutes` comes from one SQL fragment, `totalMinutesInLang` (`src/db/queries/content.ts`), which sums `chapter_i18n.est_minutes`. The catalog's length buckets use the same value client-side (`src/lib/catalog-filters.ts`).
  - `audio_assets.duration_s` exists for every ready master.
- **C07 lesson (`e2e/player.spec.ts`).** WebKit refuses gestureless `play()` after a navigation. Only Chromium allowed the autoplay handoff in tests; WebKit's half stayed a physical check.

## Goals / Non-Goals

**Goals:**

- One tap on the home page starts tonight's tale, on every engine including iOS Safari.
- No bright first paint for an evening visitor who never chose, and the bedtime control on every public page.
- An ending that closes the ritual instead of opening a catalog.
- Lengths that agree with the audio everywhere.
- The critique's copy and polish findings, plus DESIGN.md recording the new rules.

**Non-Goals:**

- Pricing or checkout on the locked panel. Stage 2 (`add-subscription-checkout`) owns the offer; this change only rewrites the placeholder copy.
- Offline (C15).
- A sleep-timer default change. Left open, see Open Questions.
- Following `prefers-color-scheme`. Still banned by DESIGN.md: the clock rule replaces it.
- Any server-side knowledge of the visitor's time or preference.

## Decisions

### 1. Tonight's tale plays in place: the card hosts the Player, no navigate-then-autoplay

The tonight card renders the existing `Player` (tale configuration: `nextHref = null`, `lockedNextHref = null`), so the press is the user gesture and `play()` runs in the same document.

- **Alternative rejected:** a deep link (`?play=1` or a sessionStorage handshake like `fab:autoplayNext`). WebKit blocks post-navigation gestureless playback (C07), so it would fail exactly on the primary device.
- **Why the Player works on an ISR page:** it already carries resume, progress sync, Media Session and listen analytics. It is a client component that reads nothing user-specific at render, so the home page stays ISR-cacheable.
- **What `getHomePage` must return:** tonight's first chapter ids (`chapterId`, `chapterI18nId`) and its newest READY audio asset (`id`, `durationS`), via a query-layer read that keeps the published-only default and market visibility in SQL.
- **When there is no ready audio,** the card keeps a link to the story page (the spec scenario "Tonight's story without narration").
- **Cache:** the existing `story:<id>` / `catalog:<lang>` tags and the UTC-midnight revalidate already cover the payload. A publish of new audio revalidates `story:<id>`, so the home tag set must include tonight's `story:<id>`. Verify it is already attached; add it if not.

### 2. Bedtime control in the header, compact, on every page

- `BedtimeToggle` moves into the `[lang]` layout header, after the nav links, and is removed from the tale and episode pages.
- **Form:** a compact push button with a plain crescent SVG glyph plus visible short text on ≥sm and glyph-only below. Its `aria-pressed` + `aria-label` stay as today, which keeps the Accessible player controls requirement met. Minimum 44×44 px hit area.
- **Root chooser:** it also gets the bootstrap and `.bedtime-scope` plus the toggle, because it is a public page.
- **Hydration:** the toggle renders with `aria-pressed={false}` on the server and syncs from the `<html>` attribute on mount (today's behaviour). Moving to the header keeps the risk to a one-frame label change, never a theme flash: the theme comes from the bootstrap, not the toggle.

### 3. Tri-state preference and the clock default, decided in the pre-paint bootstrap

- **One pure function** `resolveBedtime(stored: string | null, localHour: number): boolean`:
  - `"on"` → true.
  - `"off"` → false.
  - Anything else → `localHour >= EVENING_START_HOUR (19) || localHour < MORNING_END_HOUR (6)`.
- **Bootstrap:** `BEDTIME_BOOTSTRAP_SCRIPT` is generated from the same constants, with the logic inlined as a string so it runs before paint, and calls `new Date().getHours()` (the device's local clock). A unit test evaluates the generated bootstrap string against the pure function over a stored × hour table, so the two can't drift.
- **No live switching** when the clock crosses 19:00 or 06:00 while a page is open: a page that changes under a listener is a surprise. The next page load applies the rule.
- **The toggle still writes the explicit choice.** Rejected: expiring an explicit "off" at the next evening. That hides the choice from the parent; the spec says explicit wins.
- **Privacy:** the hour is read in the browser and never sent anywhere. No cookie is introduced, the server render is identical for everyone, and ISR is unaffected.
- **e2e consequence:** suites asserting daylight colours could flip when CI runs between 19:00 and 06:00 in the runner's time zone.
  - Both Playwright configs pin `timezoneId: "UTC"`.
  - The shared test setup uses `page.clock.setFixedTime` at a daytime hour, unless a test opts into the evening.
  - Bedtime tests drive the clock explicitly: 20:30 → on, 14:00 → off, stored "off" at 21:00 → off.

### 4. Play is the dominant control; secondary controls on one quiet row

- **Play/pause:** a 56 px solid circle, `bg-neutral-900` with a white glyph. Both already have bedtime remaps; the remap ladder gains nothing new. It is DESIGN.md's single sanctioned solid round control.
- **Seek:** the seek bar and the time readout share the row to its right.
- **Sleep timer:** moves to a secondary row in 14 px Ink Soft.
- **Home "Listen" button:** removed. The tonight card's play is the action.
- **Touch targets:** every interactive control in the player reaches 44×44 px.

### 5. Known length before playback

- The server passes `durationS` (from the ready asset) to `Player`.
- At rest the readout shows `formatTime(durationS)` alone, as a quiet length label. Once metadata loads or play starts, it switches to the running `current / duration` pair.
- No audio request is made, so Text first holds (an e2e asserts zero audio requests before the press, which already exists for story pages; extend it to home).
- The slider's `aria-valuetext` uses a localized message (`player.positionOf`) instead of the hard-coded English "of".

### 6. Good-night close for tales

- **`Player` gains `endPresentation: "goodnight" | "none"`.** Tale pages and the home card pass `"goodnight"`; book episodes pass `"none"`, because their end already belongs to autoplay or the locked stop.
- **Natural end with `"goodnight"`:**
  - A polite live region shows a one-line localized close (e.g. "The end. Good night.").
  - The play button stays mounted, so focus is never lost, but its glyph and label become "Listen again".
  - The seek row is hidden.
  - Nothing scrolls and nothing starts. Media Session `playbackState = "none"`.
- **A sleep-timer stop is not a natural end:** the player stays in its paused state (spec scenario).
- **Related stories:** the tale page's related block moves BELOW the "about this tale" block, so the mandatory editorial block follows the story directly and recommendations are the page's last thing. That still satisfies seo-discovery's Internal linking.

### 7. One length source: narration first, estimate second

- `totalMinutesInLang` becomes a per-chapter sum of `COALESCE(<newest READY master's minutes>, est_minutes)`.
- **Minutes from seconds:** `MAX(1, (duration_s + 30) / 60)` in integer arithmetic, i.e. round to nearest, never 0. 5:28 → 5.
- **Newest READY master:** a correlated subquery `ORDER BY version DESC LIMIT 1` on `audio_assets` joined through `chapter_i18n`.
- **Everything follows from the one fragment:** cards, the tonight card, related stories, the catalog's SQL length filter and its client-side buckets.
- **Per-chapter lengths:**
  - Episode list items and the story page meta line use the chapter's ready audio when the payload has it, else `estMinutes`.
  - The tale page's meta line gains the length as its first item, matching the tonight card ("~5 min · Tale · Ages 3–7").
- **Rejected:** a stored `display_minutes` column. It would need a migration and a pipeline write for a value SQL can derive.

### 8. Copy fixes (no requirement change)

- **Disclosure** (`DisclosureLabel`) renders PRODUCT.md's binding wording:
  - With an editor: "Public-domain classic, retold with AI and edited by {name}. Narrated by AI voices."
  - Without one (only beta versions): "Public-domain classic, retold with AI. Narrated by AI voices."
  - The reviewer line and the policy link follow as today.
  - The old `aiNote` ("reviewed by a human editor") is removed; it doubled and contradicted the editor line.
- **`locked.note`** becomes parent-facing ("Subscriptions open soon — until then, the story text is free to read below."). `LockedPanel`'s sign-in becomes an underlined link.
- **Vocabulary:** visitors see "Chapter" for book parts (breadcrumb, list, prev/next); "episode" stays an internal and spec term. The prev/next row keeps fixed positions: a three-column grid with empty cells, instead of collapsing empty `<span>`s.
- **Book overview:** a primary "Start with chapter 1 · Free" link (or "Start with chapter 1" when chapter 1 is not free in a market), styled as the secondary solid button DESIGN.md already sanctions.

### 9. Layout and polish

- **Reading measure:** story text and about-block paragraphs get `max-w-prose` (DESIGN.md's own rule; the detector measured 86–100 characters).
- **`text-wrap: pretty`** on `p` in `globals.css`.
- **Catalog filters on phones:**
  - Below `sm`, `CatalogBrowser` renders a single "Filter" disclosure button showing the active-filter count, with the panel collapsed by default.
  - At `sm` and up the panel is always visible, as today.
  - No new filter axes.
- **Chooser:**
  - It gets the bootstrap, `.bedtime-scope` and the header toggle.
  - The note moves from `text-neutral-400` (2.6:1) to Ink Soft.
  - The composition is reworked within DESIGN.md: name, one-line purpose, languages as full-width shelf rows (hairline-bordered, 44 px+).
  - The visual detail is settled with `/impeccable bolder` during implementation.
- **DESIGN.md** gains or amends rules:
  - Bedtime control in the header.
  - The evening default (a named rule beside the Bedtime Remap Rule).
  - The solid play circle.
  - The good-night close.
  - The chooser composition.
  - The prose measure restated.
  - Then the sidecar is regenerated with `/impeccable document`. The detector's 14 "undocumented colour" findings are resolved by listing the bedtime ladder in the frontmatter tokens.

## Risks / Trade-offs

- **[A visitor whose device clock or time zone is wrong]** gets the "wrong" default. Mitigation: one tap on the always-present header control fixes it, and the choice is remembered.
- **[Daytime visitors who prefer dark, or evening visitors who prefer light]** must choose once. This is accepted, and it is the point of the remembered explicit choice.
- **[Home page weight]:** the Player bundle now loads on home. It is already in the shared client chunk graph of story pages, so the bundle-size check measures the delta. Text-first is unaffected because audio stays `preload="none"`.
- **[Listen analytics]:** home plays are ordinary plays of the same `chapter_i18n` id, so rollups count them correctly. There is no new event type.
- **[e2e flakiness from the clock]:** handled by pinning the time zone and a fixed daytime clock by default (decision 3).
- **[SQL cost]:** a correlated subquery per chapter per listed story. The catalogs are tiny (tens of stories). Revisit with a join if a listing ever exceeds a few hundred rows.

## Migration Plan

- No schema migration and no data backfill: the lengths derive from existing `audio_assets` rows.
- **Deploy:** the normal CI → staging path, then the staging sweep:
  - Home tap-to-play on iPhone WebKit plus the device matrix.
  - Evening default with a forced clock.
  - Header toggle on every page type.
  - Good-night close.
  - Lengths on the pigs tale (5 min).
  - Then production.
- **Rollback:** revert the commit; no state to undo. Stored `"off"` values written by the toggle are meaningful under both the old and the new bootstrap.

## Open Questions

- **Sleep-timer default:** should it be "End of this episode" instead of "Off"? It is left out of this change because it alters the Sleep timer requirement's default and deserves its own owner decision.
- **Evening window:** 19:00–06:00 is a guess at the bedtime slot for children aged 3–10. Revisit with G1 listening-time data (`listen_events` carry server receive time only, so this needs the rollups' hour distribution if one is added later).
