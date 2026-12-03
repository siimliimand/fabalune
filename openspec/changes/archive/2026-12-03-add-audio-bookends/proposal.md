## Why

Every Fabaluna narration currently starts on the story's first sentence and stops three seconds after its last. A bedtime story told by a person has a frame: a warm welcome, a goodnight, then quiet. Adding that frame makes the audio feel like a ritual rather than a file, and it makes the site's audio recognisable in podcast apps, where none of the website's design is visible. The audio pipeline is now stable (C05 onwards, the chain is at v5). Only one title, Hansel and Gretel, is published on production. That makes now the cheapest moment to change the shape of every narration, before the content gate (C13 5.1) publishes 12–15 more.

## What Changes

- **Spoken intro for every tale and episode.** A short, warm opening written for that story, about 10–20 seconds and spoken by the story's narrator voice. The AI-voices disclosure stays in text: on every page, and in the podcast show and episode descriptions. It is not spoken (owner decision, 2026-12-02).
- **Spoken outro for every tale and episode.** Tales close with a goodnight. Book episodes other than the last close with a gentle "next time" line, then the goodnight.
- **New pipeline step `bookends`.** It drafts the intro and outro text for each story, language and episode. The owner edits the draft, and a named person approves it before any speech is generated; for non-English versions that is the native reviewer.
- **Voice generation.** The intro and outro are generated as separate pieces of audio, outside the story script. Stories that already have audio keep their existing story recordings; only the short new pieces are generated.
- **Mastering** assembles intro, story and outro into one speech-only file under the unchanged loudness rule.
- **Speech-to-text verification** covers the intro and outro.
- **Bedtime music, played by the player.** One shared track, chosen by the owner, is kept separate from episode files. The pipeline turns it into a seamless loop at a quiet loudness, records its licence and publishes it once. After a tale ends, or a book episode ends without the next one starting, the player loops the music for the length the parent chooses:
  - The choices are Off, 5, 10, 20 or 30 minutes, and the default is 10.
  - The choice is remembered on the device.
  - The music fades out at the end, and the good-night close offers a "Stop music" control.
  - Replacing the track later needs no re-mastering or re-approval of any episode.
- **Existing audio is re-rendered with bookends.** Hansel and Gretel on production and the staging titles go through `bookends`, `voice` (bookends only), `master`, `qa`, sign-off and `publish` again. The music works for every story, old or new, as soon as a track exists.

## Capabilities

### New Capabilities

None. The behaviour belongs to existing capabilities.

### Modified Capabilities

- `audio-narration`:
  - ADDED: spoken intro and outro, and the shared bedtime music track (separate from episode audio, loopable, quiet, licence recorded).
  - MODIFIED: "Speech-to-text verification" now covers the intro and outro.
- `content-pipeline`: ADDED the intro and outro step, with drafting, editing and approval by a named person, a native reviewer for non-English versions.
- `player`:
  - ADDED: bedtime music after the story, with the parent's choice of length remembered on the device.
  - MODIFIED: "Good-night close" gains a stop-music control.

## Impact

- **Pipeline:**
  - new `pipeline/steps/bookends.ts`, a prompt, and per-language tone settings;
  - `voice.ts` generates the intro and outro pieces;
  - `master.ts` moves to chain v6, which assembles the speech;
  - `qa.ts` checks the intro and outro text;
  - `publish.ts` refuses unapproved intros and outros;
  - `status.ts`;
  - new CLI commands `bookends` and `music`. `music` prepares the loop, publishes it to the public bucket, keeps the source privately, and writes the provenance file and the site's track file.
- **Site:**
  - the player's music mode, which reuses the same audio element so playback continues with the screen locked;
  - the music choice in the player menu;
  - "Stop music" on the good-night close;
  - en/de messages.
  - Lengths, analytics and the podcast feed are unchanged, because the episode file is still the story.
- **Database:** no change.
- **Cost:** about 30–40 seconds of extra speech per episode, plus re-rendering the titles that already have audio. No story recordings are regenerated.
- **Owner input needed:**
  - choose the music track and confirm its licence allows commercial use;
  - approve each story's intro and outro.
