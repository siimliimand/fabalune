## Why

The pages exist but the listening experience is a bare native `<audio>` element. The product lives or dies at bedtime: a parent plays an episode, locks the phone, and needs it to stop quietly by itself. That is the player spec (`openspec/specs/player/`), written before any code and still entirely unimplemented — and `add-listen-tracking` (C10), the G1 metric source, hangs off this player.

## What Changes

- The minimal audio element becomes the bedtime player of site plan §6.4: custom play/pause/seek controls, Media Session integration (lock-screen title, artwork and play/pause/seek controls), a sleep timer (fixed durations plus "end of this episode") with a fade-out before stopping, and autoplay to the next episode unless "stop after this episode" is chosen.
- Resume: an episode resumes from where the listener stopped, stored device-local only (localStorage, permitted by the privacy spec; cross-device resume for signed-in users stays `add-free-accounts`' scope).
- Bedtime mode: a dark, low-brightness presentation toggled by the listener and remembered on the device.
- The site becomes installable: web app manifest, home-screen icons, apple-touch-icon and theme color. No service worker — current browsers no longer require one for installation, and offline episodes belong to `add-paid-streaming`.
- The player moves to `src/components/player/` per the repository layout; pages pass display data and strings as props (the established client-component pattern).

## Capabilities

None — the change implements the baseline `player` requirements without altering them (cross-device resume completes with `add-free-accounts`; offline episodes with `add-paid-streaming`; listen events with `add-listen-tracking`).

## Impact

- Code: new `src/components/player/` (client player, sleep-timer menu, bedtime toggle) and `src/lib/player/` (pure, unit-tested timer/resume/autoplay logic); `src/components/story/Player.tsx` deleted; tale and episode pages pass the new props; `[lang]/layout.tsx` gains the bedtime bootstrap; `globals.css` gains the bedtime theme; new `src/app/manifest.ts` and `public/` icons; `src/messages/en.json` player/bedtime strings.
- Dependencies: none — Media Session, manifest and storage are browser APIs; no service worker, no PWA library.
- No database, migration or API changes; audio still flows through `/api/stream/<assetId>` unchanged.
- Playback is touched end to end: staging verification plus the physical device checklist (lock screen, timer, install) are part of the change, recorded in `docs/spikes/`.
