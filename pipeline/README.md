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
pnpm pipeline voice    <slug> --lang en        TTS → segments (line-by-line default; --mode dialogue)
pnpm pipeline master   <slug> --lang en        ffmpeg: pauses, gain, two-pass loudnorm, fade, MP3
pnpm pipeline qa       <slug> --lang en        Scribe transcription vs script, loudness, duration
pnpm pipeline publish  <slug> --lang en        gates → D1 writes → R2 placement → revalidate
pnpm pipeline status                           what waits at which step, and what it has cost
pnpm pipeline cast ...                         voices and story_cast management
```

## Layout

| Path         | Contents                                                                          |
| ------------ | --------------------------------------------------------------------------------- |
| `cli.ts`     | The commander program: commands, `--env staging\|production`, help texts          |
| `config.ts`  | The `.env.pipeline` loader and per-environment resolution                         |
| `steps/`     | One module per pipeline step; each is resumable and idempotent                    |
| `providers/` | Thin seams over ElevenLabs, an OpenAI-compatible chat API, OpenRouter's Image API |
| `prompts/`   | Versioned prompt files (retell, localization sheet, script, cover-*)              |
| `styles/`    | Cover series styles (`<id>.json`, versioned; `house` is the default)              |
| `covers/`    | Per-story cover settings: style + trademark checklist (`<slug>.json`)             |
| `assets/`    | Bundled OFL font for the in-code title fallback                                   |
| `io/`        | D1 REST client, R2 S3 client, revalidate caller, state manifests                  |
| `work/`      | git-ignored owner-edited working drafts (retell text, sheets)                     |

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
