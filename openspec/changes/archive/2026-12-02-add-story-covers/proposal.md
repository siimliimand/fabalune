## Why

Every story page, link preview, podcast episode and lock screen currently falls back to the site's default card. The specs already expect covers (`player` "lock screen shows the cover", `content-pipeline` "Cover approval", `seo-discovery` "Social preview cards"), and the site plan lists an AI cover as a pipeline step. Nothing produces covers yet: `pipeline/steps/` has no cover step and publish hard-codes `coverApproved: false`. Covers are needed before launch (C13 task 5.2) for three reasons:

- shared links get more clicks with a story picture than with the default card;
- the plan's YouTube test needs a still cover image;
- Google Images is a discovery channel for a children's-story site, and a cover with the story's title on it gives that channel something to show.

## What Changes

- **New pipeline `cover` step**, run from the command line for each (story, language) once that language's text is approved. It runs separately from the audio steps, and publishing the text or audio never waits for it. The step has five stages:
  1. **Visual brief:** an English description of the story's characters, setting, key objects, cover scene and mood. A text model writes it once per story from the approved English master. It is saved in the story's work folder, the owner can edit it, and every language reuses it so the characters look the same on every cover. For a book, the brief fixes the characters and setting once, and each episode gets its own scene from that episode's text.
  2. **Generation:** a square cover image from one fixed prompt template. The prompt carries the story's title in the target language, the author line "fabaluna.com", the series style, the story's trademark checklist and the visual brief.
  3. **Title check:** OCR reads the title back from the generated image. A misspelled title is regenerated a limited number of times. If it still fails, the pipeline generates the picture without text and draws the title and author line on it in code.
  4. **Human approval:** a named person approves the cover against the story's trademark checklist. The approval is recorded (who, when, which image), together with a short alt text in the target language.
  5. **Publish:** the approved cover is uploaded in fixed sizes under the existing `covers/<lang>/<slug>` convention. The story's language version is marked as having a cover, and its page is revalidated.
- **Per-episode covers for books:** every episode of a book gets its own cover per language. It shows the book title, the episode title and "fabaluna.com", in the book's style, with the book's characters. The book keeps a cover of its own for the overview page. Each episode cover is checked and approved separately. Episode pages, their preview cards and the lock screen show the episode cover, falling back to the book cover.
- **Series styles:** stored as versioned style definitions in the repository. Each story uses one style: its book's or series' style, or else the house default. Each cover records the style and version it was made with, so an approved cover is never changed silently and any cover can be regenerated.
- **Trademark checklists:** a list for each story of the designs it must not imitate, drawn from the film adaptations named in catalog §7 and §1. Stories with no recorded checklist get the generic rules, plus a warning in the status report.
- **Story pages show the cover:**
  - as a visible image with the localized alt text;
  - in the page's structured data as an image object;
  - in the language sitemap as an image entry.
  - Open Graph and the player artwork switch from "the file exists in the bucket" to "the published record says a cover exists". The default card stays the fallback.
- **Covers in listings:** the catalog, collection pages, related stories and the home page show each story's cover on its card, and tonight's story shows its cover. A coverless story gets a placeholder tile.
- **Disclosure:** pages that show an AI cover say so in the existing disclosure label.
- **Image provider:** OpenRouter, model `openai/gpt-image-2.6-sunburst`. Its cost is recorded like every other provider call and counts toward the story's cost limit.

## Capabilities

### New Capabilities

_None._ Covers extend existing capabilities.

### Modified Capabilities

- `content-catalog`:
  - **ADD** Covers in story listings: the cover on every story card and on tonight's story, with a placeholder for stories without one and lazy loading below the first screen.

- `content-pipeline`:
  - **ADD** Cover production: a cover step that may run once the language's text is approved and never blocks text or audio publication. It covers the title and author line in the image, the exact-title check with fallback, and a series style per story.
  - **ADD** Cover visual brief: one reviewable English brief per story, reused across languages and, for books, across episodes, plus a scene for each episode.
  - **ADD** Episode covers: every episode of a book has its own cover per language, carrying the book title and the episode title.
  - **ADD** Trademark checklist: a per-story list that is fed into generation and used in approval.
  - **MODIFY** Cover approval: the approval names the person, the image and the localized alt text, and an approval for an older image does not carry over to a regenerated one.
- `seo-discovery`:
  - **ADD** Story cover on the page: a visible image with localized alt text, an image object in the structured data and an image entry in the sitemap. Episode pages show the episode cover and fall back to the book cover.
  - **MODIFY** Social preview cards: the preview image is the cover when a published cover is recorded, the default card otherwise, and never cropped so that the title is cut.
- `editorial-format`:
  - **MODIFY** Disclosure label: pages showing an AI-generated cover state that the illustration is AI-generated and was reviewed by a person.

## Impact

- **Pipeline:**
  - new `pipeline/steps/cover.ts`, a new image provider next to `pipeline/providers/llm.ts`, and new prompts in `pipeline/prompts/` (`cover-brief.md`, `cover-image.md`);
  - style files in `pipeline/styles/`;
  - trademark checklists in the story work folder;
  - a CLI `cover` command with `--approve`/`--approved-by`/`--redo`;
  - `pipeline/steps/publish.ts` (the upload guard reads the recorded approval);
  - the status ladder (cover reported as a separate track, not a step in the audio chain).
- **Data:** an additive D1 migration adds cover columns on `story_i18n` and `chapter_i18n` (version, alt text, approval). Applied to local, staging and production.
- **Site:**
  - `src/lib/player/artwork*.ts` (adds a large size and a version for cache busting; the R2 existence check is replaced by the D1 record);
  - the story page (a visible cover image);
  - `JsonLd.tsx` (image object);
  - the sitemap generator (image entries);
  - the disclosure label UI strings in every language.
- **Pricing:** `src/lib/pipeline/pricing.ts` gets a rate line for the image model.
- **Dependencies:** an image library for resizing, WebP/JPEG encoding and the fallback title rendering (`sharp`), and an OCR call. The OCR choice is made in design.md.
- **Environment:** the existing `LLM_*` OpenRouter credentials are reused. A new `IMAGE_MODEL` setting defaults to `openai/gpt-image-2.6-sunburst`.
- **Plan documents:**
  - `docs/implementation-plan.md` §9.2 and §10 add this change as a Stage 1 item, alongside `add-dialogue-voice-default`. It supports the C13 content gate and does not build ahead of a gate.
  - §7.10 is updated: square master, title in the image, and the Open Graph card fits the whole square inside 1200×630.
