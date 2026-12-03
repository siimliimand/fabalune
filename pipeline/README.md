# The content pipeline

The laptop CLI that takes a public-domain source to a published, narrated
episode (plan §7.7, change `add-pipeline-cli`). One operator, resumable
steps, every paid request costed.

```
pnpm pipeline source   <slug> --url <pd-url>   fetch + normalize the PD source, create the story draft
pnpm pipeline retell   <slug>                  LLM retelling to the story bible → local draft
pnpm pipeline retell   <slug> --apply          apply the owner-edited draft to D1 (similarity gate runs here)
pnpm pipeline localize <slug> --lang de        localization sheet + translation draft
pnpm pipeline script   <slug> --lang en        speaker script from the final text + cast sheet
pnpm pipeline voice    <slug> --lang en        TTS → segments (dialogue default; --mode line) + the intro/outro
pnpm pipeline master   <slug> --lang en        ffmpeg chain v6: intro + story + outro, pauses, fade, −16 LUFS → MP3
pnpm pipeline qa       <slug> --lang en        Scribe vs intro + script + outro, loudness, duration
pnpm pipeline publish  <slug> --lang en        gates (incl. bookends) → R2 placement → D1 writes → revalidate
pnpm pipeline music    --file <path> --source … --licence …   prepare the shared bedtime music loop (once)
pnpm pipeline status                           what waits at which step, and what it has cost
pnpm pipeline cast ...                         voices and story_cast management
```

## Layout

| Path         | Contents                                                                             |
| ------------ | ------------------------------------------------------------------------------------ |
| `cli.ts`     | The commander program: commands, `--env staging\|production`, help texts             |
| `config.ts`  | The `.env.pipeline` loader and per-environment resolution                            |
| `steps/`     | One module per pipeline step; each is resumable and idempotent                       |
| `providers/` | Thin seams over ElevenLabs, an OpenAI-compatible chat API, OpenRouter's Image API    |
| `prompts/`   | Versioned prompt files (retell, localization sheet, script, cover-*)                 |
| `styles/`    | Cover series styles (`<id>.json`, versioned; `house` is the default)                 |
| `bookends/`  | Per-language intro/outro settings (`<lang>.json`: tone, goodnight / next-time words) |
| `covers/`    | Per-story cover settings: style + trademark checklist (`<slug>.json`)                |
| `assets/`    | Bundled OFL font for the in-code title fallback                                      |
| `io/`        | D1 REST client, R2 S3 client, revalidate caller, state manifests                     |
| `work/`      | git-ignored owner-edited working drafts (retell text, sheets)                        |

## Bookends (spoken intro and outro)

```
pnpm pipeline bookends <slug> --lang <l> [--episode N | --episodes a-b] [--redo] [--dry-run]
pnpm pipeline bookends <slug> --lang <l> [--episode N] --approve --approved-by "<name>"
```

Drafts an intro (at most 60 words) and an outro (at most 50) per chapter
(a tale is chapter 1; a book: every chapter unless `--episode(s)`) in the
target language, from that language's approved text. It refuses when the text
is not approved. The draft is `pipeline/work/<slug>/bookends.<lang>.json`
(git-ignored; edit it by hand):

```json
{ "chapters": { "1": { "intro": "...", "outro": "..." }, "2": { "intro": "...", "outro": "..." } } }
```

An existing draft is kept unless `--redo`. `--approve` checks the text (not
empty, within the word caps, no all-capital words, no "!!"; hard failures
refuse the approval; a missing goodnight or "next time" wording is only a
warning) and records `bookends:approval:ch<N>` in the manifest with the
approved text and its sha256. Editing the draft afterwards makes the approval
stale until `--approve` is run again (`status` shows "edited since approval").
Other steps read bookends only through `readApprovedBookends()`. The model is
`LLM_MODEL_BOOKENDS` (default: the retell model).

## Voice, master, QA and publish with bookends (chain v6)

- **voice** renders two extra items per chapter, `voice:chN:bookend:intro` and
  `…:outro`: the APPROVED text (`readApprovedBookends`), single-voice TTS with
  the cast's `Narrator` voice and settings, retained as
  `segments/chN/{intro,outro}.<digest>.mp3`. They re-render only when their
  approved text, the narrator voice/settings, the model or the dictionary
  changes; story lines/chunks are never touched. `--redo all` includes them;
  `--redo-bookend intro|outro` re-rolls one. Voice refuses before any request
  when the chapter's bookends are not approved.
- **master** (chain v6) concatenates intro (+800 ms) → story → (≥1000 ms) →
  outro, then the 3 s tail fade, two-pass loudnorm and the −16 LUFS
  makeup/limiter converge, one MP3 encode measured as encoded. The episode
  file is speech only. `timings` carry `kind: "intro" | "line" | "outro"`.
  It refuses without approved bookends or without their current audio.
- **qa** compares the transcript with intro + script + outro; misses inside a
  bookend are named `bookend:intro` / `bookend:outro` (re-roll with
  `voice --redo-bookend`).
- **publish** refuses (`bookends` gate) an audio chapter without a current
  approval or whose master speaks an older one, and adds the bookend TTS to
  the cost.
- **Publishing affects the front door's example** (refine-chooser-front-door
  task 4.2): the "how a story is made" section quotes Hansel and Gretel —
  "In ours, she outwits her with a quick trick, and nobody gets hurt." /
  „…ohne dass die Hexe in den Ofen gestoßen wird." (messages `howMade.example*`,
  production-backed 2026-12-03). A RE-RETELLING of `hansel-and-gretel` or its
  UNPUBLISHING in either language makes that static copy false: update
  `howMade.example*` in `src/messages/en.json` and `de.json` in the same
  change (the chooser prerenders without the database, so the copy is baked
  at build time).

## Bedtime music (`pnpm pipeline music`)

The player plays one shared bedtime track after an episode (looped, length
and on/off chosen by the parent); it is never mixed into episode files.
Prepare it once:

```
pnpm pipeline music --file <path> --source <text> --licence <text> [--licence-url <url>] [--attribution <text>] [--dry-run]
```

The command makes a seamless loop (the source minus its first 4 s, whose
last 4 s are crossfaded, equal-power, into the source's first 4 s), normalizes
it to −24 LUFS (≤ −22 required) with true peak ≤ −1.5 dBTP measured on the
encoded file, encodes MP3 CBR 128 kbps stereo, and uploads it to the PUBLIC
bucket as `music/bedtime-v<version>.mp3`. The original and its provenance go
to the private bucket (`music/source/bedtime-v<version>.<ext>`). It writes
`pipeline/music/bedtime.json` (licence, source, digests, measurements) and
`src/lib/player/bedtime-music.json` (`{ "track": { key, version, durationS } }`,
read by the site) — commit both and deploy. The same source with the same
settings is a no-op; a new source is the next version.

## The one-way import rule

**Nothing under `src/` may import from `pipeline/`.** The pipeline may import
`src/` shared types, schema and pure modules (relative imports, as
`scripts/seed.ts` does). This keeps the ffmpeg wrappers, the ElevenLabs SDK
and the node-only IO out of the Worker bundle — `pnpm check:bundle-size`
stays untouched because nothing in the app's import graph reaches here.

Where logic is shared on purpose, it lives in `src/lib/pipeline/` (pure:
script schema, similarity, placement, cost, status ladder) and both sides
import it — the CLI runs exactly what the future admin UI (C19/C20) and the
Workflows move (C21) will use.

## Configuration

Copy `.env.pipeline.example` to `.env.pipeline` (git-ignored) and fill in
the credentials — see `docs/owner-runbook.md`, the pipeline section, for the
least-privilege recipe. Every command takes `--env staging|production`
(default `staging`).
