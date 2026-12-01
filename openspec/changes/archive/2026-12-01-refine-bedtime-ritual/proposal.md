## Why

The 2026-12-01 Impeccable critique of the public site (`.impeccable/critique/2026-12-01T08-43-40Z__src-app-lang.md`, 26/40) found that the craft is sound but the product's one job, **starting tonight's story in a dark room**, is not served by the page flow:

- Home "Listen" only navigates. The parent then has to find a small outlined play button on the story page.
- Bedtime mode can be switched on only next to a player, so the first evening visit is a full-white home page.
- The end of a tale is silence followed by a recommendation grid.
- Lengths shown to parents contradict the real audio.

The owner chose to fix all of it and to push the bedtime identity further rather than polish within the current daylight look. This should land before the launch deploy (`launch-free-mvp` 5.2), because the free MVP's G1 data measures exactly this nightly ritual.

## What Changes

- **Tonight's story plays from the home page.** The tonight card carries the player itself, so one tap starts the tale with no navigation. Text-first still holds: nothing downloads before that tap.
- **Bedtime mode on every public page.** The toggle moves into the site header of the language tree, so home, catalog, book overview, collection hubs and info pages all offer it.
- **Evening default.** When the listener has never made an explicit choice, pages are shown in bedtime mode during the device's local evening and night hours. This is computed on the device before first paint and sends nothing to the server. An explicit choice, on or off, always wins and is remembered as today.
- **A gentle end.** When a tale's narration ends, the player shows a quiet good-night close in place of the controls' idle state. It does not move focus or scroll toward other stories. The related-stories links stay on the page, below it.
- **Honest lengths.**
  - Cards, the tonight card and story pages show the length of the finished narration when one exists, and the text estimate only otherwise.
  - The player shows the known length before playback instead of "0:00 / 0:00".
- **A stronger primary action.** Play becomes the visually dominant control: a larger solid control meeting the 44 px touch-target minimum. The sleep timer and bedtime controls move to a quieter secondary row. Book overviews get a primary "Start with chapter 1 · Free" action.
- **Copy and polish from the critique (no requirement change):**
  - The locked-panel note is rewritten for parents.
  - The disclosure line renders the binding PRODUCT.md wording without the doubled "reviewed by" claim.
  - The locked panel's sign-in gets a link affordance.
  - One chapter vocabulary.
  - Localized slider text.
  - The catalog filters collapse on phones.
  - The language chooser gains the Night Shelf character (contrast-failing note fixed).
  - The reading column gets a prose measure.
  - `text-wrap: pretty`.
- **DESIGN.md is updated** to record the new rules: header bedtime control, evening default, play as the one solid round control, the good-night close, and the chooser composition. The sidecar `.impeccable/design.json` is regenerated.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `player`:
  - **Bedtime mode** becomes reachable from every public page, not only next to a player.
  - **Bedtime preference remembered** gains the local-evening default for listeners who never chose.
  - **ADDED:**
    - **Good-night close** after a tale ends.
    - **Known length before playback.**
- `content-catalog`:
  - **Home page** gains in-place playback of tonight's story.
  - **ADDED: Displayed story length**: shown lengths come from the finished narration when one exists.

## Impact

- **Code:**
  - `src/app/[lang]/layout.tsx` (header toggle).
  - `src/lib/player/bedtime.ts` (bootstrap gains the clock default; tri-state preference).
  - `src/components/player/BedtimeToggle.tsx`, `src/components/player/Player.tsx` (dominant play, secondary row, known duration, good-night close).
  - `src/app/[lang]/page.tsx` (tonight card hosts the player).
  - `src/app/[lang]/[section]/[slug]/page.tsx` and `[episode]/page.tsx` (toggle removed from the player area, meta-line length, start-with-chapter-1, prose measure).
  - `src/components/story/*` (LockedPanel, DisclosureLabel, StoryCard, catalog-browser).
  - `src/app/page.tsx` (chooser).
  - `src/app/globals.css` (bedtime remaps for any new surfaces).
  - `src/messages/*.json`.
- **Query layer:**
  - `src/db/queries/content.ts` / `src/lib/stories.ts`: the home payload must carry tonight's playable audio (asset id, chapter ids, duration).
  - Listing lengths prefer the ready master's duration.
  - No migration: `audio_assets` already records the duration.
- **Cache:** no new tags. The home page already revalidates nightly and on `story:<id>` / `catalog:<lang>`.
- **Tests:**
  - Unit: bootstrap clock logic, length selection.
  - e2e: home in-place play, header toggle on every page, evening default with an injected clock, explicit-off wins, good-night close, known duration.
  - The device matrix (WebKit) covers the home tap-to-play.
- **No new dependencies, no privacy change** (the clock is read on the device only), no CSP change (the bootstrap stays the existing inline script).
- **Docs:** DESIGN.md + sidecar, the `player` and `content-catalog` specs on archive.
