# add-audio-player — staging and production verification

Evidence for `openspec/changes/add-audio-player/` tasks 5.1–5.3, recorded 2026-11-27.
The physical device checklist (task 5.2) is owner-side — see the last section.

## Local

Numbers re-run in full on 2026-11-27 at the final state of the change (the
mid-implementation run at commit `0ec400f` recorded earlier counts; the
committed suites are the source of truth).

- `pnpm check` green: typecheck, biome (179 files), unit suites **279/279**
  across 24 files (32 new: sleep-timer expiry/re-arm/fade curve, resume
  eligibility/throttle, autoplay decision branches, artwork URL branches),
  edge-runtime check, bundle size 1983.49 KiB gzip of the 7 MiB budget.
- E2E against the OpenNext preview (`pnpm test:e2e`): **46/46**, including
  `e2e/player.spec.ts` (12 tests):
  - playback through the custom controls (play → advancing time → pause);
  - resume after reload (seek 8 s, pause-forced save, reload, play → resumes);
  - sleep timer re-armed from a stored near-future deadline fades and stops,
    stored deadline consumed;
  - sleep menu drives the deadline state;
  - "End of this episode" stops at the natural end, no navigation, one-shot;
  - autoplay navigates `/en/stories/seed-the-sleepy-train/1` → `/2` and starts
    from zero without a second gesture (Chromium-scoped, see below);
  - a running sleep timer keeps its remaining time across the autoplay
    transition — armed with a near deadline, episode 1 ends, autoplay opens
    episode 2, the re-armed timer fades and stops there, deadline consumed
    (the ADDED "Sleep timer continuity" scenario end to end;
    Chromium-scoped, see below);
  - Oz ep1 → paid ep2 stops quietly on the same page;
  - bedtime persists across reload, `aria-pressed` state, stores off again;
  - keyboard operation (Enter/Space on the play button, arrow keys on the
    seek bar, `aria-valuetext` position);
  - manifest JSON (name, standalone, 3 icons) and all icon files served;
  - apple-touch-icon link + theme-color meta in the root layout.
- The local-audio reality: the free-chapter 302 points at the same-origin
  placeholder of `.dev.vars`, which serves nothing. The player spec therefore
  installs a page-scoped Playwright route answering `/api/stream/*` with the
  committed 30 s fixture `e2e/fixtures/tone-30s.mp3` (Range-aware) — the
  stream endpoint's own contract stays covered by `e2e/stream.spec.ts`. The
  30 s fixture makes natural ends reachable in tests.
- Device matrix (`pnpm test:e2e:devices`): **90 passed, 2 skipped**. The skips
  are the two gestureless post-navigation plays (the autoplay start and the
  sleep-timer continuity transition) on iphone-safari (WebKit's MiniBrowser
  also rejects Chromium launch flags — that is why the flag is applied
  through a `browserName`-scoped fixture, the stream.spec pattern). The
  WebKit halves are exactly the physical lock-screen check below. The bedtime
  book's two free chapters are the autoplay fixture (additive seed, fixed
  ULIDs, 30 s audio).

## Staging (`https://staging.fabaluna.com`, deploy 46003870327 green)

Seed re-run with `scripts/seed.ts --staging` (idempotent; added the bedtime
book + 4 new R2 objects, all existing rows/keys untouched).

- Health: `{"status":"ok","ok":true,"buildVersion":"aLT0i-0a_PMhnQqCBhFJ9","dbReachable":true}`.
- Player pages: `/en/stories/seed-the-sleepy-train`, `/1`, `/2` → 200; the
  episode page carries the custom controls (`aria-label="Play"`,
  `aria-label="Sleep timer"`), the stream `src=/api/stream/01M8EGK84S3…`, the
  Bedtime mode button and the pre-paint `fab:bedtime` bootstrap.
- Autoplay wiring: sleepy-train ep1 hands off to ep2 (free, ready audio);
  Oz ep1 renders the player with no next (ep2 paid).
- Playback gates unchanged: free asset → 302 to the public bucket
  (`…r2.dev/en/seed-the-sleepy-train/ch1-v1.mp3` → 200 `audio/mpeg`, range →
  206); paid asset without auth → 401.
- Installable shell: `/manifest.webmanifest` (name, standalone, 3 icons);
  `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`,
  `apple-touch-icon.png` all 200 `image/png`.

## Production (`https://fabaluna.com`, manual workflow run 46004498425 green)

- Health: `{"status":"ok","ok":true,"buildVersion":"z0ep27ydPdXzbaV4gSnzx","dbReachable":true}`.
- Empty catalog by design: home shows "Stories are being prepared"; seed slugs
  404 (e.g. `/en/stories/seed-the-sleepy-train`); unknown story 404 with the
  `x-robots-tag: noindex, nofollow` fail-safe.
- Isolation re-verified by remote D1 query: `stories = 0`, `subscriptions = 0`.
- Manifest + icons served (200).

## Owner-side remainder (task 5.2 — physical device checklist)

~~To run before archive, on real devices against staging.~~
**Owner ran the checklist on real devices against staging — confirmed working (2026-11-27).**
All checks passed: background and lock-screen playback with title and controls, lock-screen
seek, the audible sleep-timer fade (the Web Audio gain path works on iOS), bedtime darkness,
home-screen install on both platforms, and autoplay-next. Recorded by the owner's confirmation;
no deviations to sign off.

- [x] iPhone Safari: background and lock-screen playback with title and
      controls; lock-screen seek; audible sleep-timer fade (the Web Audio
      gain path — the design's risk note applies: if the fade is inaudible on
      iOS, record the deviation for sign-off); bedtime darkness; home-screen
      install; autoplay-next across a book (the WebKit half of the skipped
      e2e).
- [x] Android Chrome: the same checklist (autoplay-next is already
      device-matrix-proven on the Chromium engine).
- [x] Cover artwork: pending by design — the pipeline produces no covers yet
      (convention `covers/<lang>/<slug>-512.webp`); the lock screen shows
      title and controls. Confirmed acceptable — not failed on artwork.
