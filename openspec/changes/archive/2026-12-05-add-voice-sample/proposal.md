## Why

Our own research found that AI narration is the attribute parents reject most often ("flat AI voice", plan §2.4 and risk register). The home page already lets a listener play tonight's story in place, but that player is presented as a bedtime choice (duration first, a full 8–15-minute tale). A parent deciding during the day whether the voices are any good will not start a whole tale to find out, and on phones the player sits below the fold under the cover. A short sample, placed right under the site's one-line description, lets people hear the multi-voice cast in under a minute. That answers the AI worry faster than any copy can.

Now: the G1 gate clock started 2026-12-04, so the sample has to arrive without distorting the tale-completion metric it is measured against.

## What Changes

- Each enabled language's home page gets a small "Hear the voices" control directly under the main heading, before tonight's story. One button and one line: it plays a short excerpt (about 30–45 s) in place, with no navigation, and fetches nothing before the press.
- The excerpt is a dialogue passage cut from the approved narration of a **published** tale in that language, so the multi-voice cast can be heard. One sample is live per language at a time. Each sample is its own short audio asset, and a named person approves it before it goes live (the same human sign-off as an episode).
- The "Narrated by AI voices" statement appears next to the sample, in the site's one wording per language.
- Sample plays are counted separately from tale and chapter listening and **never** enter the gate metrics (tale completion, chapter-2 progression, paying share, return). The owner can see sample starts and completions per language on their own, so it can be checked whether hearing the voices leads visitors into stories.
- Unchanged: tonight's story card (cover, then details, then player), story pages (cover above player, an owner decision from 2026-12-02), and the "how a story is made" section.
- When a language has no approved sample, the control does not render. Nothing breaks and no placeholder is shown.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `content-catalog`: the "Home page" requirement gains the voice sample (its position under the main heading and before tonight's story, in-place playback, absence when there is no sample).
- `audio-narration`: ADDS "Voice sample": a sample is an excerpt of an approved narration of a published tale in the same language, meets the same loudness bar, and needs a recorded human approval before it goes live.
- `listening-analytics`: ADDS "Voice sample plays": counted per language and day, kept out of every gate metric, with the same anonymity rules as listen events.

## Impact

- **Home page**: `src/app/[lang]/(site)/page.tsx` plus a new small client component (not the full `Player`: no resume, no media session, no bedtime mode). New UI strings in en and de. The German strings go to Sandmann.
- **Data**: a new D1 table for voice samples (language, R2 key, duration, source chapter version, offsets, approval) and a daily counter for sample plays. Both need a migration.
- **Delivery**: samples are free audio, served publicly with cache headers under the existing "Public delivery of free audio" requirement. No entitlement check applies and the private bucket is not involved.
- **Analytics**: a separate, bounded ingest path for sample events. The existing `/api/listen` and `listen_rollups` stay exactly as they are, so `pnpm metrics gates` cannot change.
- **Pipeline**: a command that cuts an excerpt from an approved asset (picking the passage with the speaker timings), loudness-checks it, uploads it, and records the approval. `pnpm metrics` gains a sample line.
- **Content**: one sample each for en and de before ship. The de sample comes from a Sandmann-approved published tale.
- **No change** to CSP, entitlement, prices or payments.
