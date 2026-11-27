# add-story-pages — staging verification record (2026-11-27)

Implementation proof for `openspec/changes/add-story-pages/` tasks 5–6. The
public page tree landed on the query layer: language chooser at `/`, per-language
home (tonight's story + highlights), catalog with client-side filters, tale
page, book overview with free/paid markers, episode pages (free player /
locked panel), collection hubs, About and editorial-policy pages, `next-intl`
4.16.2 without middleware, and the validated `[section]` segment (decision E).

## Local (tasks 5.1–5.3)

- `pnpm check` green: typecheck, biome, unit suites (sections, cache tags,
  tonight's-story pick, client filters, `listCatalogWithCollections` — 6 new
  workers tests), edge-runtime check, bundle budget **1969.07 KiB gzip** of
  the 7 MiB budget (next-intl included).
- E2E against the seeded preview: **34/34 chromium** — 19 existing specs
  (smoke updated to the chooser; the revalidation-cycle spec survives the
  route restructure unchanged at `/en/stories/<slug>`) + 15 new page specs
  (chooser, home, catalog + all four filters, tale page composition, book
  markers, episode navigation, locked panel, collection hubs, beta label +
  noindex meta, 11 404 paths, About/editorial-policy).
- Device matrix `pnpm test:e2e:devices`: **68/68** (34 specs × iPhone WebKit
  - Android Chromium) — tale playback through the CSP redirect, book
    overview, episode pages, locked panel, seeking all exercised on both
    engines.

## Staging (task 6.1) — `https://staging.fabaluna.com`

CI deployed `5011034` (green), staging re-seeded with the beta fixture
(`4 stories (1 beta version)`):

| Check                 | Result                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| `/api/health`         | ok, new build id `e701391b…`, db reachable                                                                   |
| `/` chooser           | English link present, "Choose your language"                                                                 |
| `/en` home            | tonight's story = Three Little Pigs (only published tale), Oz highlight                                      |
| `/en/stories` catalog | exactly the 2 published stories; no beta/draft rows                                                          |
| tale page             | About block, "Reviewed by seed", AI-narration note, `Ages 3–7`, `<audio preload="none" src="/api/stream/…">` |
| book overview         | 1× Free, 2× With-subscription markers, episodes 1–3 in order                                                 |
| episode 1 / episode 2 | free player vs locked panel with "Subscriptions open soon" (no price, no checkout)                           |
| collection hub        | Brothers Grimm → pigs story                                                                                  |
| beta page             | `<meta name="robots" content="noindex, nofollow">` + Beta label + audio-pending note                         |
| 404 paths             | `/de/stories`, `/en/geschichten`, `/en/collections`, draft slug, episode 99, episode `two` → all 404         |
| free playback gate    | 302 → `https://pub-….r2.dev/en/seed-the-three-little-pigs/ch1-v1.mp3` → 200 `audio/mpeg` (8.6 MB)            |
| paid playback gate    | signed-out → 401 `{"error":"sign in required"}`                                                              |
| revalidation          | ISR active (`x-opennext: 1`); `POST /api/admin/revalidate` alive (401 without token)                         |
| indexing posture      | global `X-Robots-Tag: noindex, nofollow` unchanged                                                           |

The token-authenticated revalidation cycle itself was proven end to end
locally (`e2e/revalidate.spec.ts`, stale-while-revalidate flow on the new
route tree); the staging token is owner-held, so the same drill on staging
stays in the runbook if ever needed.

## Device checklist (task 6.2)

- Automated part: the device matrix above covers tale playback, book
  overview, episode page, locked panel and seeking on iPhone-profile WebKit
  and Android-profile Chromium against the local preview — 68/68 green.
- Physical remainder (owner, `docs/owner-runbook.md` Phase 5): locked-screen
  playback + lock-screen controls + real backgrounding on the physical
  iPhone Safari and Android Chrome against `https://staging.fabaluna.com`.

## Production (task 6.3) — deployed 2026-11-27, run 45996912828

Manual `Deploy production` workflow green (e2e suite ran first), then verified
on `https://fabaluna.com`:

- health ok, new build id `IFYRqj1…`, db reachable
- chooser 200; `/en` renders the empty state ("Stories are being prepared");
  catalog 200 with "No stories yet"; story/episode/collection/beta addresses
  all 404 (no content by design — production carries no seed)
- `/en/about` 200; wrong section word 404
- noindex posture unchanged: `X-Robots-Tag: noindex, nofollow` + disallow-all
  robots.txt (ALLOW_INDEXING still unset — fail-safe held)
- isolation unchanged: 0 subscriptions, 0 webhook_events, 0 stories,
  0 story_i18n, 0 collections. (The webhook-path isolation drill was not
  repeated: this deploy touches page code only — runbook Phase 4 rule.)
