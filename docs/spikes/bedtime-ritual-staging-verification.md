# refine-bedtime-ritual: verification (2026-12-01)

Change: `openspec/changes/refine-bedtime-ritual`. Commit `6103aa8`; CI and staging deploy green (runs 46618826131 / 46618826540).

## Local

- Unit and workers tests: 626 passed.
- Desktop e2e: 88/88, including the new `e2e/bedtime-ritual.spec.ts` with 13 tests.
- Device matrix: 174 passed, 2 skipped. To get there, the catalog-filter tests now open the phone "Filter" disclosure first.
- A pre-existing cache leak in `e2e/revalidate.spec.ts` was found and fixed. Its deleted fixture tale stayed tonight's story on the cached home page; the cleanup now purges `catalog:en` and `lang:en`.
- Bundle: 2115.15 KiB, 14.6 KiB more than before.
- Visual check: phone, desktop and bedtime screenshots of the chooser, home, catalog, tale, book and locked chapter.

## Staging sweep (https://staging.fabaluna.com), Playwright, 390×844

### Home: tonight's tale plays in place

Chromium and WebKit gave the same results:

- Today's pick is the seed pigs. The card shows "~12 min · Tale · Ages 3–7" and the player shows the known length "12:00" at rest.
- Pressing play starts audio on `/en` itself; the URL is unchanged.

### Evening default (UTC clock fixed at 20:30, no stored choice)

`data-bedtime="on"` was set and exactly one header bedtime control was present on each of these pages:

- `/`
- `/en`
- `/en/stories`
- the real pigs tale
- the Oz book
- `/en/about`

### Lengths

The real pigs tale (`/en/stories/the-three-little-pigs`) has a 5:29 master against a larger text estimate:

- The meta line reads "~5 min · Tale · Ages 3–7".
- The player shows "5:29" at rest.

### Copy

- **Disclosure:** "Public-domain classic, retold with AI and edited by The Fabaluna Editors. Narrated by AI voices. · How we edit". This is PRODUCT.md's binding wording.
- **Locked chapter 3:** "This chapter is part of the subscription … Subscriptions open soon — until then, read on below."
- **Before this commit:** staging rendered the raw keys `disclosure.aiNote` and `player.bedtimeOn/Off` for about eight minutes. The strings had landed with the legal-pages commits ahead of the code; `6103aa8` resolved it.

### Text first

- **Chromium:** zero stream requests before the press.
- **WebKit:** one request with status 0 to `/api/stream/<id>` and no bytes. Production's older build (hansel-and-gretel) shows the same, so this is not a regression. Playwright's WebKit reports the media element's URL registration as a request even under `preload="none"`.

## Production

See the change's task 8.3 entry in `tasks.md`.
