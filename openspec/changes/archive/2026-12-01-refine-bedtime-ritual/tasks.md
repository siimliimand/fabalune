## 1. Pure logic

- [x] 1.1 In `src/lib/player/bedtime.ts`:
  - Add `EVENING_START_HOUR` (19) and `MORNING_END_HOUR` (6).
  - Add a pure `resolveBedtime(stored, localHour)` (`"on"` → true, `"off"` → false, otherwise the evening window).
  - Regenerate `BEDTIME_BOOTSTRAP_SCRIPT` from the same constants.
  - Unit test: a table over stored ∈ {on, off, null, junk} × hours 0–23, asserting the pure function AND the evaluated bootstrap string set the same attribute.
- [x] 1.2 In `src/db/queries/content.ts`:
  - Change `totalMinutesInLang` to the per-chapter `COALESCE(newest READY master minutes, est_minutes)` sum, with minutes from seconds rounded to the nearest minute and at least 1.
  - Export a pure `displayMinutes(durationS | null, estMinutes | null)` for per-chapter use.
  - Unit test the pure helper.
  - Workers test: a story with est 7 min and a 328 s ready master lists 5 min; with no ready master it lists 7.
- [x] 1.3 Extend the home read (`src/db/queries/content.ts` + `getHomePage` in `src/lib/stories.ts`):
  - Tonight's tale carries its first chapter's `chapterId`, `chapterI18nId` and newest READY audio (`id`, `durationS`) or null.
  - Published-only and market visibility stay in SQL.
  - Confirm the home cache entry carries tonight's `story:<id>` tag; add it if not.
  - Workers test for both the with-audio and without-audio cases. (Done as a unit test of the pure `tonightPlayback` helper in `src/lib/tonight.ts`, over the already workers-tested `getStoryEpisodes`; publish always revalidates `catalog:<lang>`, so no new tag is needed.)

## 2. Player

- [x] 2.1 Restyle the play/pause control as the 56 px solid ink circle.
  - Seek bar and time readout share its row.
  - The sleep timer moves to a secondary row in 14 px Ink Soft.
  - Every interactive player control reaches a 44×44 px hit area.
  - Bedtime remaps verified: no new colour, or a remap entry added in `globals.css`.
- [x] 2.2 Add a `durationS` prop.
  - At rest, show the known length instead of "0:00 / 0:00", then switch to the running `current / duration` after metadata or play.
  - Localize the slider's `aria-valuetext` through a new `player.positionOf` message.
- [x] 2.3 Add the `endPresentation: "goodnight" | "none"` prop. On a natural end with `"goodnight"`:
  - A polite live region shows the localized close.
  - The play button stays mounted as "Listen again" (replays from 0).
  - The seek row is hidden, nothing scrolls or starts, and Media Session is set to `playbackState = "none"`.
  - A sleep-timer stop keeps the paused state.
- [x] 2.4 Make the bedtime toggle header-ready.
  - Move `BedtimeToggle` to `src/components/BedtimeToggle.tsx` (or keep its path and re-export it).
  - Give it the crescent SVG glyph plus short text on ≥sm and glyph-only below, with a 44 px hit area.
  - `aria-pressed` and `aria-label` stay unchanged.

## 3. Pages

- [x] 3.1 Update `src/app/[lang]/layout.tsx`: render the bedtime toggle in the header for every page of the language tree.
- [x] 3.2 Remove the toggle from the tale page and the episode page.
- [x] 3.3 Update the root chooser `src/app/page.tsx`:
  - Add the bootstrap script, `.bedtime-scope` and the toggle.
  - Recompose it as name, one-line purpose and full-width hairline language rows of at least 44 px.
  - Move the note to Ink Soft.
  - Refine the composition with `/impeccable bolder` within the updated DESIGN.md.
- [x] 3.4 Update the home tonight card (`src/app/[lang]/page.tsx`):
  - When audio exists, render the Player (tale configuration, `endPresentation="goodnight"`, `durationS`, artwork) in place of the "Listen" link.
  - Without audio, keep a link to the story page.
  - The title stays a link to the story page.
- [x] 3.5 Update the tale page `[slug]/page.tsx`:
  - The meta line leads with the display length.
  - Pass `durationS` and `endPresentation="goodnight"` to the Player.
  - Story text gets `max-w-prose`.
  - Move the related-stories block below the "about this tale" block.
- [x] 3.6 Update the book overview:
  - Add a primary "Start with chapter 1 · Free" link ("Start with chapter 1" when it is not free).
  - Episode list items show the per-chapter display length.
- [x] 3.7 Update the episode page `[episode]/page.tsx`:
  - Pass `durationS` and `endPresentation="none"`.
  - Use "Chapter" vocabulary in the breadcrumb and prev/next.
  - Lay prev/next out in a fixed three-column grid so "All chapters" never moves.
  - Story text gets `max-w-prose`.
- [x] 3.8 Update `src/components/story/AboutBlock.tsx`: paragraphs get `max-w-prose`.
- [x] 3.9 Update `globals.css`: `p { text-wrap: pretty; }`.

## 4. Copy

- [x] 4.1 Rewrite `DisclosureLabel` to PRODUCT.md's binding wording.
  - With an editor: "Public-domain classic, retold with AI and edited by {name}. Narrated by AI voices."
  - Without one: "Public-domain classic, retold with AI. Narrated by AI voices."
  - The reviewer line and policy link follow.
  - Remove the old `aiNote`.
  - Update any e2e/unit assertion on the old string.
- [x] 4.2 Update `LockedPanel`:
  - The parent-facing `locked.note`.
  - The sign-in becomes an underlined link.
- [x] 4.3 Update `src/messages/en.json`:
  - Bedtime header strings.
  - `player.positionOf`, the good-night close, "Listen again".
  - "Start with chapter 1" variants.
  - Chapter vocabulary.
  - The filter disclosure label with the active count.
  - The chooser purpose line.

## 5. Catalog on phones

- [x] 5.1 Update `catalog-browser.tsx`:
  - Below `sm`, a single "Filter" disclosure button showing the active-filter count, with the panel collapsed by default and `aria-expanded`/`aria-controls` wired.
  - At `sm` and up the panel is always visible.
  - Filter behaviour is unchanged.

## 6. Design system

- [x] 6.1 Update DESIGN.md:
  - The header bedtime control.
  - A named Evening Default rule (19:00–06:00 device clock, explicit choice wins, never `prefers-color-scheme`).
  - The solid play circle as the one sanctioned solid round control.
  - The good-night close.
  - The chooser composition.
  - The prose measure restated.
  - The bedtime ladder colours added to the frontmatter tokens.
- [x] 6.2 Regenerate `.impeccable/design.json` with `/impeccable document`, preserving DESIGN.md. (Sidecar-only refresh per document.md Step 4b: narrative re-derived from DESIGN.md, Play Button updated, Bedtime Control + Language Row added, bedtime ladder colorMeta; `impeccable context` reports no drift.)

## 7. Tests

- [x] 7.1 Make e2e robust to the clock:
  - Pin `timezoneId: "UTC"` in both Playwright configs.
  - Shared setup fixes the clock at a daytime hour unless a test opts into the evening.
  - All existing suites stay green.
- [x] 7.2 Add e2e for bedtime:
  - The header toggle is present and works on chooser, home, catalog, book overview, a collection hub and About.
  - The evening default: 20:30 → bedtime at first paint, with no `data-bedtime` absent→present flip observed after load.
  - 14:00 → daylight.
  - Stored "off" at 21:00 → daylight.
  - Stored "on" at 14:00 → bedtime.
- [x] 7.3 Add e2e for home and player:
  - Pressing play on the tonight card starts audio without a URL change.
  - No audio request happens before the press.
  - The known length is shown at rest.
  - The good-night close appears on a natural end with focus still on the replay control.
  - A timer stop does not show the close.
  - Run the device matrix (WebKit iPhone) for the home tap-to-play.
- [x] 7.4 Add e2e for lengths and copy:
  - The pigs fixture shows the audio-derived length on card, tonight card and tale meta.
  - The disclosure renders the binding wording.
  - The locked panel shows the new note and a link-styled sign-in.
  - The phone catalog shows the collapsed filter.
- [x] 7.5 `pnpm check` is green (typecheck, biome, unit + workers, edge-runtime, bundle budget; record the home bundle delta). (2026-12-01: 626 unit/workers; desktop e2e 88/88; device matrix 174 passed / 2 skipped after making the catalog-filter tests open the phone disclosure and fixing a pre-existing cache leak in `revalidate.spec.ts` — its cleanup now purges `catalog:en`/`lang:en`, since a deleted fixture tale had stayed tonight's story; bundle 2115.15 KiB, up from 2100.52 KiB, so +14.6 KiB.)

## 8. Verify and ship

- [x] 8.1 Re-run `/impeccable critique` on `src/app/[lang]` and record the score against the 26/40 baseline. (2026-12-01: 30/40 Good, up from 26; a single-context re-score from the screenshots and staging sweep, flagged DEGRADED in `.impeccable/critique/2026-12-01T09-45-25Z__src-app-lang.md`. Left over: a ±15 s skip, continue listening, a subscription explanation.)
- [x] 8.2 Run the staging sweep after the CI deploy:
  - Home tap-to-play.
  - The evening default with a forced clock.
  - The header toggle on every page type.
  - The good-night close.
  - The pigs tale at 5 min.
  - Unchanged: free 302 → audio/mpeg, paid 401, beta noindex, robots disallow-all, feed.
  - Record evidence in `docs/spikes/`. (Done: `docs/spikes/bedtime-ritual-staging-verification.md`.)
- [x] 8.3 Production deploy (still dark per `launch-free-mvp`): (2026-12-01 run 46619631307 green: health 200; `X-Robots-Tag: noindex, nofollow` and robots disallow-all; the hansel-and-gretel home card shows ~6 min and 6:20 at rest and plays in place (380 s); disclosure in the binding wording; header toggle present.)
  - Health, noindex posture, the hansel-and-gretel home card plays in place, and its length matches its audio.
- [x] 8.4 Run `openspec validate refine-bedtime-ritual --strict` and the pre-archive verification. (2026-12-01: strict-valid. 6 requirements and 15 scenarios mapped to code and tests: header toggle and evening-default e2e plus the `resolveBedtime` × bootstrap table; good-night and timer-stop e2e; known length at rest (e2e, staging, production); in-place home play (e2e on Chromium and WebKit, production) with the link fallback covered by the `tonightPlayback` unit test and seen live; displayed lengths (workers, unit and e2e).)
