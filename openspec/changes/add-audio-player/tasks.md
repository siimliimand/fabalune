## 1. Player logic (pure modules)

- [x] 1.1 Create `src/lib/player/sleep-timer.ts`: the fixed duration list (10/15/20/30 minutes) plus the end-of-episode option, deadline computation and re-arm from a stored deadline, and the fade curve (1→0 over ~5 s) as pure functions; unit tests for expiry math, re-arm with remaining time, and curve bounds/monotonicity
- [x] 1.2 Create `src/lib/player/resume.ts`: the localStorage position store keyed by chapter id (`fab:pos:<chapterId>`), throttled saves, eligibility rules (≥ ~5 s in, ≥ ~15 s from the end, cleared on completion); unit tests against a fake storage
- [x] 1.3 Create `src/lib/player/autoplay.ts` (end-of-episode decision: stop-after → stop, next free → navigate, next locked or absent → stop quietly) and `src/lib/player/artwork.ts` (cover-convention URL over the public audio base, null when unconfigured); unit tests for every branch

## 2. Player component and page wiring

- [x] 2.1 Create `src/components/player/Player.tsx` (client): real `<audio preload="none">` plus custom play/pause, seek bar, elapsed/total time and the sleep-timer menu; strings via props from the `player` message namespace; keyboard operability and accessible state per the ADDED "Accessible player controls" requirement
- [x] 2.2 Wire Media Session in the player: metadata (episode title, story title as artist, album, artwork prop), play/pause/seekbackward/seekforward/seekto action handlers, throttled `setPositionState`
- [x] 2.3 Implement the autoplay handoff: on natural end run the autoplay decision, `router.push` to the next free episode with the `fab:autoplayNext` flag consumed on mount, prefetch of the next href, quiet stop for locked or absent next episodes
- [x] 2.4 Create the bedtime toggle client component (persists `fab:bedtime` in localStorage), the `[data-bedtime]` dark low-contrast theme in `globals.css`, and the pre-paint bootstrap script in `[lang]/layout.tsx`
- [x] 2.5 Delete `src/components/story/Player.tsx`; tale and episode pages pass the new props (asset id, chapter id, titles, next/previous, artwork, strings); extend the `player` namespace and add bedtime strings in `src/messages/en.json`

## 3. Installable shell and seed fixture

- [x] 3.1 Create `src/app/manifest.ts` per the bundled manifest/PWA guides; generate 192/512 and maskable icons from the favicon into `public/`; add `apple-touch-icon` and theme color to the root layout metadata; no service worker
- [x] 3.2 Extend `scripts/seed.ts` with one additive book that has two free chapters (the autoplay happy-path fixture); existing seed rows and R2 keys untouched

## 4. Local verification

- [x] 4.1 Unit suites green: sleep timer, resume, autoplay decision, artwork URLs
- [x] 4.2 `pnpm check` green (typecheck, lint, unit, edge-runtime check, bundle-size budget)
- [x] 4.3 E2E green against `pnpm preview`: playback through the custom controls, resume after reload, timer expiry from a stored past deadline, end-of-episode prevents navigation, autoplay navigates and starts on the two-free-chapter book, Oz episode 1 → paid episode 2 stops quietly, bedtime persists across reload, keyboard operation, manifest JSON and icons served; the existing `pages.spec.ts` still passes

## 5. Deploy and verify

- [ ] 5.1 Push and let CI deploy staging; verify the player flows on staging with the seeded content
- [ ] 5.2 Run the physical device checklist on iPhone Safari and Android Chrome: background and lock-screen playback with title and controls, lock-screen seek, audible sleep-timer fade, bedtime darkness, home-screen install on both platforms, autoplay-next; record results in `docs/spikes/` (cover artwork noted as pending the pipeline)
- [ ] 5.3 Run the manual production deploy workflow; verify health, noindex posture and isolation unchanged, and the empty-catalog pages render sanely
- [ ] 5.4 `openspec validate --strict` passes and all tasks are checked off
