## Context

The audio chain today: `script` (LLM speaker script from the approved text) → `voice` (ElevenLabs, dialogue mode by default; segments retained in the private bucket) → `master` (concat with pauses → 3 s tail fade → two-pass loudnorm to −16 LUFS → makeup + limiter fixed point → MP3 CBR 96 kbps mono; chain v5, codec-overshoot re-converge) → `qa` (Scribe transcribes the mastered file; WER ≤ 2 % and sentence alignment) → human sign-off bound to the master digest → `publish` (public bucket for free audio, `audio_assets` row with duration, loudness, provenance).

The player already has a good-night close for tales (refine-bedtime-ritual), autoplay-next for books, a sleep timer with "end of this episode" (the same control as "stop after this episode"), a volume fade, device-only preferences (bedtime mode) and Media Session.

Published audio: Hansel and Gretel (en) on production; the staged titles on staging. The owner wants every story framed by a warm intro and a goodnight outro, followed by one shared bedtime track whose length parents choose.

## Goals / Non-Goals

**Goals:**

- Intro and outro are part of the episode file, so website, podcast apps and downloads hear the same spoken frame.
- Adding bookends to an existing title costs only the bookend TTS; story segments are reused.
- Music is a player feature: parents choose off / 5 / 10 / 20 / 30 minutes; the track can be replaced without touching any episode.

**Non-Goals:**

- Choosing the music track (owner).
- Music in podcast feeds or downloads (they get the speech file only).
- Per-story or per-collection music, music under the voice, sound effects.
- Showing intro/outro text on the page or in read-along (timings mark them; read-along ignores them).
- A spoken AI disclosure (owner decision 2026-12-02 — the disclosure stays in text on pages and in the podcast show and episode descriptions; bookends must never claim a human storyteller).

## Decisions

### 1. Bookends are separate mini-scripts, not lines of the story script

Prepending lines to the speaker script would shift every line index (line mode) or re-chunk the text (dialogue mode), invalidating every retained segment. Each chapter instead gets two voice items, `voice:chN:bookend:intro` and `voice:chN:bookend:outro`, each one narrator utterance voiced with the cast's "Narrator" voice and settings (single-voice TTS, the line-mode request shape), retained by content digest. Each bookend re-renders only when its own approved text changes, so editing the intro leaves the outro and the story alone.

### 2. A `bookends` pipeline step, shaped like `cover`

`pnpm pipeline bookends <slug> --lang <l> [--episode N|--episodes a-b] [--redo] [--dry-run]` drafts from the approved text of that language (refuses otherwise — `textApprovalBlocker`) into `pipeline/work/<slug>/bookends.<lang>.json` (`{ chapters: { "1": { intro, outro } } }`, git-ignored, owner-edited). `--approve --approved-by <name> [--episode N]` records `bookends:approval:chN` with the approved text snapshot and the sha256 of the normalized text. `readApprovedBookends` is the only reader: it reports "not approved" or "edited since approval" (the draft file differs from the digest).

Drafts are written in each language directly (not translated) from `pipeline/prompts/bookends.md` with per-language tone guidance in `pipeline/bookends/<lang>.json`. Hard checks: intro ≤ 60 words (≈ 25 s), outro ≤ 50 words, no "!!", no all-caps words. Soft warnings: an outro without the language's goodnight words, or a non-last episode's outro without a "next time" phrase. Episode position (tale / first / middle / last; a one-chapter book counts as last) steers the outro.

### 3. Mastering chain v6: speech only

The speech is `[intro, story plan…, outro]` with an 800 ms pause after the intro and at least 1000 ms before the outro (the script's own last pause wins if longer), then the unchanged v5 path: 3 s tail fade, two-pass loudnorm to −16 LUFS, makeup + limiter fixed point, codec-overshoot re-converge, MP3 CBR 96 kbps mono. `MASTER_CHAIN_VERSION` → 6; the input hash adds each bookend's segment digest. Timings gain `kind: "intro" | "line" | "outro"`, with story-line offsets shifted by the intro. A manifest without approved bookends cannot be mastered under v6 (refusal names `pnpm pipeline bookends …`), so the catalogue never mixes framed and unframed episodes.

### 4. QA and publish

QA's expected text becomes intro + script lines + outro; alignment misses inside a bookend are reported as `bookend:intro` / `bookend:outro` so `voice --redo-bookend intro|outro` re-renders just that piece. QA refuses a master whose bookend text no longer matches the current approval. Publish refuses a chapter whose bookend approval is missing or changed since the master, stores timings with `kind`, and adds the bookend TTS to the asset's cost.

### 5. The music track: prepared once by the pipeline, published as a loop

`pnpm pipeline music --file <path> --source <text> --licence <text> [--licence-url] [--attribution] [--dry-run]`:

- Builds a seamless loop: with crossfade _c_ (default 4 s), the output is T[c..D] whose last _c_ seconds are equal-power crossfaded with T[0..c] — when the player wraps to the start it continues exactly where the crossfade left off.
- Normalizes to −24 LUFS (spec allows ≤ −22; the margin covers measurement variance) with true peak ≤ −1.5 dBTP measured on the encoded file (the master helpers' compensated-ceiling re-encode).
- Encodes MP3 CBR 128 kbps stereo 44.1 kHz — music benefits from stereo, and it is downloaded once per device, not per episode.
- Uploads the loop to the PUBLIC bucket at `music/bedtime-v<version>.mp3` and the original to the private bucket at `music/source/…`; the same source digest keeps the version (no upload), a different file is the next version.
- Writes `pipeline/music/bedtime.json` (provenance: source, licence, licence URL, attribution, digests, crossfade, measured loudness, duration, public key) and `src/lib/player/bedtime-music.json` (`{ track: null | { key, version, durationS } }`) for the site. A track change therefore ships with a deploy — rare, and it keeps the track reviewable in git.

_Alternative considered:_ mixing the music into every episode file — rejected by the owner: parents cannot choose the length or switch it off, every music change would re-master and re-approve the whole catalogue, and each file grows by minutes of music.

### 6. The player's music mode

- **When:** a tale reaches `ended` (good-night close), or a book episode ends and the next one does not start (stop-after chosen, next locked, last episode). Autoplay-next → no music. Choice "off" or `track: null` → nothing, and no music control is shown.
- **Same `<audio>` element:** the player swaps `src` to the music URL and plays it with `loop = true`. iOS often blocks `play()` on a second element started from `ended` with the screen locked, while continuing on the element that was already playing is allowed. A mode ref gates every story handler (analytics, resume saving, progress sync, autoplay, ended → close) so music events never count as listening; the story's completion is recorded before the swap.
- **Length:** wall-clock time from the music start (timeupdate + a timer, since background tabs throttle), then a ~10 s fade and stop. Paused time from the lock screen does not count.
- **Choice:** "Music after the story" in the player menu next to the sleep timer: Off · 5 · 10 · 20 · 30 · 45 min · 1 · 1½ · 2 h, default 10, device-only localStorage (try/catch; unavailable storage → default).
- **Close:** "Stop music" (1.5 s fade, then stop; the close stays). "Listen again" swaps back to the story and plays from the start.
- **Sleep timer:** a fixed timer expiring during music fades and stops it. Media Session shows a localized "Bedtime music" title with the story's artwork.
- **Lengths, analytics, podcast feed:** unchanged — the episode file is the story.

### 7. Rollout order

Site code first (inert while `track` is null; the bookend code is inert until a title is re-rendered). Then the owner's track via `pnpm pipeline music` + deploy. Then staging titles, then production Hansel and Gretel: `bookends` → approve → `voice` (only bookends render) → `master` → `qa` → sign-off → `publish`. Production deploys stay DARK (no `ALLOW_INDEXING`).

## Risks / Trade-offs

- [The intro gets tiresome on the tenth replay] → hard cap ≈ 25 s and a story-specific welcome rather than a jingle; changing the template later re-renders only bookend TTS.
- [iOS refuses to continue into the music with the screen locked] → same-element src swap is the known-good pattern; verified on a physical iPhone in the device checklist (C13 5.4). Failure mode is silence, not an error.
- [iOS ignores `audio.volume`, so fades may be abrupt there] → the music is already quiet (−24 LUFS); the player uses the sleep timer's existing iOS behaviour.
- [MP3 loop gap: encoder padding leaves a few tens of milliseconds at the wrap] → the crossfaded loop makes the content continuous, so only a tiny pause remains; owner listens to the wrap before approving the track. Ambient music without a strong pulse hides it entirely.
- [Music licence] → licence fields are mandatory and recorded; the owner confirms commercial use before preparing the track.
- [No spoken AI disclosure: a listener who never sees page or feed text is not told] → the labelling rule is met in text on every surface we control; the voices imitate no real person. Revisit if guidance under EU AI Act Art. 50 changes.
- [Line timings drift — pre-existing: timings add each segment's MP3 duration, which overstates it by ~45 ms per segment] → noted for read-along (Stage 3+); not changed here.

## Migration Plan

1. No database migration.
2. Deploy site code (staging, then production DARK).
3. Owner: choose the track and confirm the licence; `pnpm pipeline music …`; commit the two JSON files; deploy.
4. Re-render staging titles, listen; then production Hansel and Gretel.
5. Rollback: setting `track` to null hides the music; republishing a previous master (retained by digest) restores an unframed episode.

## Open Questions

- Which music track (owner) and its exact licence text.
- Whether 10 minutes is the right default (owner).
