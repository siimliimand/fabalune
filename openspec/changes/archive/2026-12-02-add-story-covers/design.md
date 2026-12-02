## Context

Covers are expected by three existing contracts:

- `player`: the lock screen shows the cover;
- `seo-discovery`: "Social preview cards";
- `content-pipeline`: "Cover approval".

The site side is already wired to a key convention in the public bucket. `src/lib/player/artwork.ts` builds `covers/<lang>/<slug>-512.webp` for the player and `covers/<lang>/<slug>-og.jpg` for Open Graph. `resolveCoverOgUrl` checks R2 with a HEAD request on each ISR render and falls back to the default card. Nothing writes those keys:

- the pipeline ladder is `source → retell → (localize) → script → voice → master → qa → publish`;
- `publish.ts` refuses any `covers/` upload and passes `coverApproved: false`.

The owner decided the following in conversation on 2026-12-02:

- the title is **in** the image, for Google Images;
- the author line reads "fabaluna.com";
- series styles are stored and reused;
- a trademark checklist is fed into generation;
- generation works from an English text that describes the story;
- the image model is **`openai/gpt-image-2.6-sunburst` via OpenRouter**.

The pipeline already uses OpenRouter for text: `pipeline/providers/llm.ts` reads `LLM_BASE_URL` / `LLM_API_KEY`, and `src/lib/pipeline/pricing.ts` holds the rates. The state manifests are stored in the private bucket. `pipeline/work/` is git-ignored and serves as the local editing area.

## Goals / Non-Goals

**Goals:**

- One approved cover per (story, language), plus one per (book episode, language), with the exact title(s) and "fabaluna.com" in the image, consistent across languages and episodes, produced and published from the CLI.
- Series styles and trademark checklists that git tracks and that show up in review diffs.
- A cover's appearance on the page, in Open Graph, the player, JSON-LD and the sitemap is driven by a D1 record. This replaces the R2 HEAD check.
- Costs are recorded, nothing is regenerated silently, and re-runs resume, as the existing `content-pipeline` requirements already require.

**Non-Goals:**

- `itunes:image` on each podcast item. The 1400 JPEG is produced so a later change can adopt it.
- A YouTube 16:9 frame (the YouTube test builds its own frame from the square).
- An admin UI for approval. The CLI only, as with every other approval today; `add-admin-content-ui` can add one later.
- Style reference images sent to the model. Style is described in text for now.

## Decisions

### 1. Cover is a separate track, not a step in the ladder

`cover` gets its own CLI command and its own section in the status report. It is not inserted into `PIPELINE_STEPS`.

- **Precondition:** the language's text is approved. For the origin language that is the retell approval; for other languages, localize applied.
- **Publication:** publish never waits for a cover (spec "Story without a cover").

_Alternative:_ insert `cover` before `publish`. Rejected: it would block launches of text or audio on image approval, and it would change the ordered-steps requirement for no benefit.

### 2. Files and where they live

| What                                       | Where                                                                                                                                                               | Why                                                                                                                               |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Style definitions                          | `pipeline/styles/<id>.json` (git): `{ id, version, name, prompt, typography, palette[] }`                                                                           | Reviewed in diffs; `version` lets a style change without touching approved covers                                                 |
| Story cover settings + trademark checklist | `pipeline/covers/<slug>.json` (git): `{ style, trademarkChecks: string[] }`                                                                                         | Editorial knowledge, reviewable; missing file → style `house` + generic rules + status warning                                    |
| Visual brief                               | Private bucket, kept with the story's pipeline state; exported to `pipeline/work/<slug>/cover-brief.en.json` for editing                                            | Same pattern as retell drafts: durable, resumable from any laptop, editable locally                                               |
| Candidate images                           | Private bucket `covers-master/<slug>/<lang>/v<N>.png`, plus a local copy in `pipeline/work/<slug>/` for viewing                                                     | Masters kept for re-encoding and audit                                                                                            |
| Alt-text draft                             | `pipeline/work/<slug>/cover.<lang>.json` (and in the manifest)                                                                                                      | The approver edits it before `--approve`                                                                                          |
| Published sizes                            | Public bucket `covers/<lang>/<slug>-512.webp`, `-1200.webp`, `-1400.jpg`, `-og.jpg`; episodes `covers/<lang>/<slug>-e<NN>-<size>` (NN = zero-padded episode number) | Extends the existing convention; the localized slug in the file name is good for image SEO; a flat layout keeps one key validator |
| Episode candidates/masters                 | `covers-master/<slug>/<lang>/e<NN>/v<N>.png`                                                                                                                        | Same as story masters                                                                                                             |

The style ↔ story link lives in the story's cover file, not on `collections`, because a story can belong to several collections.

### 3. Manifest items

Manifest items, using the existing item and inputHash mechanics:

- **`cover:brief`**: one per story, in the origin-language manifest. Its hash covers the master text, `cover-brief.md` and the brief model.
- **`cover:image`** (story/book) and **`cover:image:eNN`** (episode): one item per language, in that language's manifest. Its output holds `current` and the list of `candidates`, one entry per version, each with the master key, sha256, input hash, fallback flag, the text read back, style id+version, model and alt draft. The item's cost accumulates over all attempts. The input hash covers the title(s), style id+version, checklist, brief text, assembled prompt and image model.
- **`cover:approval`** / **`cover:approval:eNN`**: approver, time, approved version, sha256 of the image, alt text, and `publishedVersion` (the `cover_version` last written to D1).

A changed input hash does **not** regenerate an image. As with audio, generation is not deterministic, so only `--redo` makes a new version. A changed hash only shows up as "stale" in the status report.

### 4. Image generation through OpenRouter

A new `pipeline/providers/image.ts` sits next to `llm.ts` and reuses `LLM_BASE_URL` / `LLM_API_KEY`. The model comes from a new `IMAGE_MODEL` setting (default `openai/gpt-image-2.6-sunburst`) and the quality from `IMAGE_QUALITY` (default `medium`).

Task 1.1 found that the model is **not** served on `/chat/completions` (HTTP 404). It uses OpenRouter's Image API: `POST <LLM_BASE_URL>/images` with `{ model, prompt, aspect_ratio: "1:1", quality, output_format: "png", response_format: "b64_json" }`. The response is `{ data: [{ b64_json, media_type }], usage: { cost } }`.

- The provider zod-validates the response at the boundary, as `llm.ts` does.
- `usage.cost` (USD) is recorded directly as the request's cost, so no token arithmetic is needed. The rate table still gets a documented line for estimates.
- Transient failures use the pipeline's existing retry rule.
- Cost is recorded per attempt, including failed OCR attempts, because those were billed too.
- Measured: $0.045 per 1024² image at medium quality (`docs/spikes/cover-provider-verification.md`).

The model also accepts `input_references` (≤16 images). Style reference images are therefore a possible later addition; they stay out of scope here.

_Alternative:_ call OpenAI directly. Rejected: OpenRouter is already the single text provider, its credentials and billing already exist, and the owner chose it.

### 4a. Episode covers

A book's brief is one JSON document: the book-level `characters`, `setting`, `keyObjects` and `mood`, the book's own `coverScene`, and an `episodes` map `{ "<NN>": { coverScene } }`. Each episode scene is written from that episode's approved English text. Brief generation runs per episode as episodes get approved, so a 20-episode book does not need all its text before the first cover.

An episode prompt uses the book's characters, setting and style with the episode's scene, so the same girl, the same dog and the same palette appear in every episode. Episode text precondition: that episode's text is approved in the target language.

**Text on an episode cover:** the book title is the main line and the episode title the secondary line, with "fabaluna.com" at the bottom. The episode number is not drawn in the image; it is in the page and the file name. This keeps the image text short, so it is more likely to be spelled correctly.

**Fallback chain on the site:** episode cover → book cover → default card. The episode cover is used for the episode page, its Open Graph card and its player artwork.

**Cost:** an episode cover costs the same as a story cover. A 20-episode book in 3 languages is 60 covers plus the book's 3, all counted toward the story cost limit. Approval is per image, but the CLI can approve a batch: `--approve --episodes 1-5` lists each image hash and alt text before recording.

### 5. Prompt templates

There are two template files, `pipeline/prompts/cover-brief.md` and `pipeline/prompts/cover-image.md`, with the content agreed on 2026-12-02. Placeholders:

- `{TITLE}`: the published title in the target language, from D1 or the localize output, never retyped;
- `{STYLE}`: the style's `prompt` and `typography`;
- `{TRADEMARK_CHECKS}`: the generic rules plus the story's list;
- `{STORY}`: the visual brief (for an episode: the book's characters/setting/mood plus that episode's scene);
- `{EPISODE_TITLE}`: the published episode title in the target language. Only the episode variant of the template has this line; story covers leave it out.

The brief prompt returns JSON with these fields: `characters`, `setting`, `keyObjects`, `coverScene`, `mood`. It is limited to 180 words of content and validated through `chatJson`.

The alt text is produced in the same step: one LLM call per language turns `coverScene` and the title into at most 125 characters in the target language.

### 6. Title check and fallback

- **Reading the text back:** a vision-capable chat model reads all text in the image (`LLM_MODEL_COVER_OCR`, default `openai/gpt-6-luna`: exact on the probe, $0.00017 per check; see task 1.1). _Alternative:_ Tesseract. Rejected: weaker on decorative lettering and diacritics, and one more native dependency.
- **Pass rule:** normalize both strings with Unicode NFC, collapse whitespace and ignore case, because stylized all-caps lettering is acceptable. Diacritics and every letter must match. On an episode cover both the book title and the episode title must match. "fabaluna.com" must also be present. Any extra text fails the check.
- **Retries:** at most `COVER_TITLE_RETRIES` (default 2) regenerations.
- **Fallback:** the template's no-text variant generates the picture with the upper third kept calm. The pipeline then draws the title and author line with `@resvg/resvg-js`, using a bundled OFL font file (explicit font buffer, so rendering does not depend on system fonts), and composites the result with `sharp`. The fallback image passes the check by construction. It is still OCR-checked as a safeguard, and it still needs human approval.

### 7. Approval and publication of a cover

- **Generating:** `pipeline cover <slug> --lang <lang> [--episode <n> | --episodes <range>]` writes the brief (once), generates, checks and stores candidate `v<N>`, then prints the local path, the checklist and the alt-text draft. A `--redo` flag makes `v<N+1>`.
- **Approving:** `pipeline cover <slug> --lang <lang> --approve --approved-by <name> [--alt "<text>"]` records the approval for the latest candidate (by sha256). It refuses when there is no alt text.
- **Publishing:** `publishCover()` encodes the four sizes from the master and uploads them through `uploadPublished` with `coverApproved: true`. Only after the uploads succeed does it write the D1 cover columns, then it revalidates the story page and the language sitemap. Uploading first means D1 never points at missing files.
  - If the language version is already published in D1, `publishCover()` runs right after approval.
  - Otherwise `publish` calls it when it writes the language version.
- **Upload guard:** the guard in `publish.ts` now gets `coverApproved` from the manifest approval matching the image's sha256. It is no longer a hard-coded `false`.

### 8. D1 record drives the site, with version cache busting

An additive migration adds four nullable columns to both `story_i18n` and `chapter_i18n`: `cover_version INTEGER`, `cover_alt TEXT`, `cover_approved_by TEXT`, `cover_approved_at INTEGER`.

- The query layer returns them.
- `coverUrl` / `coverOgUrl` / a new `coverLargeUrl` take the version and append `?v=<n>`. A replaced cover gets a new URL at once (spec "Cover replaced"). Cloudflare caches each query string under its own key.
- `resolveCoverOgUrl` stops doing an R2 HEAD and reads `cover_version`. That removes one R2 round trip per render.

_Alternative:_ versioned file names (`<slug>-v2-512.webp`). Rejected: they break the documented convention the player and Open Graph code already use, and old files would pile up.

### 9. Open Graph frame and page display

- **Open Graph frame:** `-og.jpg` is 1200×630. The whole square cover is scaled to 630 high and centred. The side bands are a blurred, darkened enlargement of the same image. No cropping, so the title stays readable (spec "Cover title in the preview").
- **Episode page:** the episode page applies the episode → book → default fallback. JSON-LD and the sitemap entry for the episode use the same resolved image.
- **Page:** the story page renders the 1200 WebP as a plain `<img>` with `width`/`height`, `alt`, `loading="eager"` and `fetchpriority="high"` above the fold. `next/image` stays unused (implementation-plan §7.10).
- **JSON-LD:** `image` is an `ImageObject` with `contentUrl`, `width`, `height` and `caption` (the alt text).
- **Sitemap:** the language sitemap adds the `image:image` namespace and one `<image:loc>` per story with a cover.

### 10. Disclosure label

The existing label component gets a cover clause, shown only when `cover_version` is set: "Illustration generated with AI and reviewed by a person". The string is translated in every UI language file. The approver's name is deliberately not shown, because the label already names the editor.

### 11. Covers in listings (added 2026-12-02 at the owner's request)

Story cards appear in the catalog, collection pages, related stories and the home page's "More stories". Each card shows the cover above its text. The home page's tonight's story shows the cover beside its text and player on wide screens, and above them on phones.

- **Image file:** the 512 WebP, versioned with `?v=` like everywhere else.
- **Loading:** card images use `loading="lazy"`. The tonight's-story cover is above the fold, so it loads eagerly.
- **One component:** a single `CoverThumb` serves both the server `StoryCard` and the client catalog browser. It is plain markup with no hooks.
- **Alt text:**
  - a card image uses the approved alt text, and it is not a separate link, because the card title already links to the story;
  - the placeholder is `aria-hidden`.
- **Placeholder:** a story without a published cover gets a square tile in the house palette with the story's title set in the serif. The grid stays even, and no image request is made.
- **Data:** cards read `coverVersion`/`coverAlt` from the rows the listings already load (full `story_i18n` rows; the related-stories mapping gains the two fields). No new query.

_Alternative:_ no image for coverless stories. Rejected: it leaves uneven rows, and most of the catalog will be coverless while covers roll out.

## Risks / Trade-offs

- [The model misspells titles with diacritics (de/fi/pl)] → OCR check plus fallback in code. Spelling is exact in the worst case, and the cost per cover is limited by the retry cap.
- [A per-language title means N covers per story, each with cost and an approval] → The brief and style are shared, so approval is a quick visual check. A language without a cover simply shows the default card.
- [Trademark lookalikes slip through] → Story checklists for every tale with a famous adaptation, the human approval gate, and a missing-checklist warning in status.
- [The OpenRouter image API shape or pricing differs from assumptions] → Task 1.1 verifies with one real call before code depends on it. The provider validates the response at the boundary.
- [Episode characters drift between episodes] → One book-level character description in every episode prompt, the same style version, and an approver who sees the previous episode's cover alongside the new one in the CLI output (path printed).
- [Approval reads a stale local file] → The approval is bound to the image's sha256 in the manifest, not to the file path.
- [Cover upload succeeds but the D1 write fails] → Re-running `--approve`/`publish` is idempotent: same keys, same version number taken from the manifest.

## Migration Plan

1. Write and apply migration `story_i18n` cover columns locally → staging → production (additive; old code ignores them).
2. Deploy the site with the D1-driven cover logic. With every `cover_version` null, the behaviour is identical to today (default card).
3. Produce and approve the first cover (hansel-and-gretel, en) on staging, then production. Check the page, OG, player artwork, JSON-LD and sitemap.

**Rollback:** set `cover_version` to NULL for the affected rows and revalidate. The site falls back to the default card. The columns can stay.

## Open Questions

- ~~Request parameters and price~~: resolved in task 1.1 (Image API, `usage.cost`, $0.045 at medium quality).
- ~~Title reader~~: resolved in task 1.1 (`gpt-6-luna`).
- The `house` style's wording and palette. The owner approves it in task 2.1 from 2–3 test renders.
