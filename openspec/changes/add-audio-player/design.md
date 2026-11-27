## Context

`add-story-pages` landed the full public page tree, but the listening experience is a bare native `<audio controls preload="none">` rendered by a server component (`src/components/story/Player.tsx`). The baseline `player` spec (`openspec/specs/player/`) — locked-screen playback, sleep timer with fade, autoplay-next, resume, bedtime mode, installability — is the contract for this change and is still entirely unimplemented. `add-listen-tracking` (C10) hangs off this player, which is why it is next in §10 after the pages.

Fixed by earlier decisions and the current code:

- ISR everywhere public; no middleware/proxy; `cacheComponents` off.
- `next-intl` without middleware; client components receive their strings as props (the `catalog-browser.tsx` pattern).
- CSP on public pages is nonce-free (`script-src 'unsafe-inline'`); the strict nonce CSPs belong to `/account` and `/admin` (outside the `[lang]` tree), planned with the accounts UI.
- Audio flows through `/api/stream/<assetId>` only; free chapters 302 to the public bucket (`media-src` already allows it).
- Tailwind 4 CSS-first with `--background`/`--foreground` variables and a `prefers-color-scheme` dark block in `globals.css`.
- The content model has no cover/artwork columns; covers are a pipeline product (site plan §7.10, `add-pipeline-cli`).
- English is the only enabled language.

## Goals / Non-Goals

**Goals:**

- The full listening experience of site plan §6.4: custom controls, Media Session lock-screen integration, sleep timer with fade, autoplay-next with "end of this episode", device-local resume, bedtime mode.
- The site installable to a home screen (manifest, icons) without a service worker.
- Pure, unit-tested player logic separated from the component (the repo's testing pattern).
- The player structured so C10 (listen events), C11 (cross-device resume) and C15 (offline) can attach without rework.

**Non-Goals:**

- No cross-device resume and no `progress` table — `add-free-accounts` (C11).
- No offline episodes, downloads or service worker — `add-paid-streaming` (C15).
- No listen events or analytics beacons — `add-listen-tracking` (C10) owns the event wiring; the player only keeps its logic in testable modules so instrumentation lands cleanly.
- No cover production — the player only consumes a documented cover-path convention (decision 6); the pipeline produces the files.
- No captions/transcripts (editorial-format scope), no checkout, no new languages.

## Decisions

### 1. Per-page player with a sessionStorage autoplay handshake — not a layout-persistent player

The player is a client component rendered by the tale and episode pages, replacing the server stub. On natural end, a pure decision function chooses: stop, or navigate to the next free episode. Navigation is `router.push` plus a `fab:autoplayNext` flag in `sessionStorage`; the next page's player consumes the flag on mount and starts playback from zero. The document survives client-side navigation, so the listener's first gesture gives sticky activation and programmatic `play()` is allowed — nothing ever autoplays without a prior gesture in the tab.

_Alternative:_ a persistent player mounted in `[lang]/layout.tsx` with a playlist fed through client context. Keeps one audio element alive across navigation (no gap between episodes), but needs global client state fed by server components, complicates every ISR page and re-binds Media Session per route. Rejected for now; documented fallback if the transition gap proves audible (risks).

### 2. Component shape and the fade

`src/components/player/` per the repository layout (§4): `Player.tsx` renders a real `<audio preload="none">` (kept for Media Session and background playback; "text first" is preserved) plus custom controls: play/pause, seek bar, elapsed/total time, and a sleep-timer menu (off / 10 / 15 / 20 / 30 minutes / end of this episode — the baseline's fixed durations plus option). Labels and keyboard operability per the ADDED "Accessible player controls" requirement; all strings come from the `player` message namespace via props.

iOS Safari ignores `audio.volume` writes, so the fade-out runs through a Web Audio `GainNode` over the element (the element still drives playback and Media Session); other browsers may use the volume property. Fade length ~5 s, easing curve in the pure timer module.

### 3. Sleep timer state lives in sessionStorage

`fab:sleepDeadline` (epoch ms) and `fab:stopAfter` are stored per tab. When autoplay navigates to the next episode, the fresh player re-arms from the stored deadline — this is what the ADDED "Sleep timer continuity" requirement pins. Session scope means the timer never outlives the tab and nothing persists about the visitor. Pure helpers (`src/lib/player/sleep-timer.ts`): duration list, deadline math, re-arm, fade curve.

### 4. Resume in localStorage, keyed by chapter id

`fab:pos:<chapterId>` holds `{positionSec, updatedAt}`; saved throttled (~5 s), on pause and on `pagehide`. On play, a stored position resumes when it is at least ~5 s in and at least ~15 s before the end; it is cleared on natural completion. The privacy spec explicitly permits the device-local listening position. The storage module is isolated so C11 adds server sync behind the same interface; the signed-in cross-device requirement of the baseline completes with C11.

### 5. Media Session wiring

On play: `navigator.mediaSession.metadata` with title (episode/tale title), artist (story title), album "Fabaluna", artwork when a cover URL is known. Action handlers for play, pause, seekbackward, seekforward and seekto (lock-screen seeking per the baseline); `setPositionState` throttled on `timeupdate` so the lock-screen scrubber is true. No dependency.

### 6. Cover artwork: a path convention, no schema change

Covers do not exist yet (no columns, no producer). The player derives the artwork URL server-side from a documented convention over the public audio base — `covers/<lang>/<slug>-512.webp` — and passes it as a prop. A missing file is ignored by the browser (no broken UI). `add-pipeline-cli`'s cover step must write that key layout (the `r2-key` schema covers audio keys only today). Until covers exist the lock screen shows title and controls; the device checklist records artwork as verified-pending.

_Alternative:_ add cover URL columns in this change. Rejected: nothing produces covers yet; the convention needs no migration, and C08 (Open Graph images) will want the same convention.

### 7. Bedtime mode: a `[data-bedtime]` theme with a pre-paint bootstrap in the `[lang]` layout

`[data-bedtime="on"]` on `<html>` switches `globals.css` to dark, low-contrast variables (independent of `prefers-color-scheme`) and dims the content column. A client toggle beside the player persists `fab:bedtime` in localStorage (the ADDED "Bedtime preference remembered"); a three-line inline script in the `[lang]` layout applies the attribute before first paint so there is no flash. CSP allows inline scripts on public pages; the nonce CSPs planned for `/account` and `/admin` never apply inside `[lang]`.

### 8. Installability: manifest route and icons, no service worker

`src/app/manifest.ts` per the bundled `manifest.md` and `progressive-web-apps.md` guides: name, short_name, description, `start_url "/"`, `display "standalone"`, theme/background colors, and 192/512 icons (plus a maskable variant) generated from the favicon; `apple-touch-icon` and `theme_color` in the root layout metadata. Chrome dropped the service-worker-and-offline requirement for menu installation (v108 mobile, v112 desktop), and the bundled guide confirms manifest + HTTPS suffices. Offline episodes are C15, which is the right moment to introduce a service worker — adding one now would put a caching layer over ISR pages for zero benefit.

### 9. Testing follows the repo's three levels

Unit: sleep-timer math/re-arm/fade curve, resume eligibility, autoplay decision, artwork URL builder. E2E (Playwright on `pnpm preview`, seed fixtures): playback through the custom controls, resume after reload, timer expiry from a stored past deadline, "end of this episode" prevents navigation, autoplay navigates and starts on a two-free-chapter book, the locked-next case (Oz ep1 → ep2 paid) stops quietly, bedtime persists across reload, keyboard operation, manifest JSON and icons served. One additive seed book with two free chapters joins the seed as the autoplay happy-path fixture (existing load-bearing rows untouched, the C06 rule). The physical device checklist (lock-screen controls and seek, background playback, audible fade, bedtime darkness, home-screen install on both platforms) runs before archive and is recorded in `docs/spikes/`.

## Risks / Trade-offs

- [iOS Safari quirks break the audible fade] → fade via Web Audio GainNode with the element still driving playback; the device checklist verifies it on iPhone; if WebAudio fails there, the verification record states the deviation (timer stops without an audible fade on iOS) for the owner's sign-off instead of shipping a broken fade.
- [Autoplay policy blocks `play()` after navigation] → sticky activation lasts for the document lifetime after the first gesture and client navigation keeps the document; e2e asserts the transition; worst-case fallback is one tap on the next page.
- [A short gap between episodes while the next page loads] → the next episode href is prefetched, so the gap is one cached RSC fetch; the layout-persistent player is the documented fallback if it proves audible at bedtime.
- [Cover artwork 404s until the pipeline produces covers] → browsers ignore missing artwork; the convention is documented for C05; the checklist marks the artwork check pending.
- [The inline bedtime bootstrap meets a future nonce CSP] → it lives in the `[lang]` layout only; nonce CSPs are scoped to `/account` and `/admin`, outside that tree.
- [Custom controls regress accessibility against the native element] → the ADDED "Accessible player controls" requirement, keyboard-path e2e assertions and labelled state pin it.
- [The sessionStorage handshake misfires on bfcache restores] → the flag is consumed on mount only and cleared on read; worst case is a missing autoplay, never an unwanted one.

## Migration Plan

1. Implement locally against the seeded local D1; `pnpm check` green.
2. Playwright suite (including the device-matrix config) green on `pnpm preview`.
3. Push: CI deploys staging; verify the player flows on staging with the seeded content.
4. Physical device checklist on iPhone Safari and Android Chrome (lock screen, fade, bedtime, install); record in `docs/spikes/`.
5. Manual production deploy; verify health, noindex posture and isolation; production has no content, so only the empty-catalog paths render there.
6. Rollback: redeploy the previous Worker version — no schema, API or cache-tag changes to unwind.

## Open Questions

None blocking. The duration list (10/15/20/30 min) and fade length (~5 s) are defaults; the owner can adjust both at verification without structural work.
