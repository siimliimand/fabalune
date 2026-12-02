# Cover provider verification (add-story-covers task 1.1)

Date: 2026-12-02. Two real calls with the pipeline's OpenRouter key, plus OpenRouter's catalog and the model page (`https://openrouter.ai/openai/gpt-image-2.6-sunburst/llms.txt`).

## Image model: `openai/gpt-image-2.6-sunburst`

- **Not served on `/chat/completions`.** A chat call returns HTTP 404: "is an image generation model and cannot be used with the chat/completions endpoint. Use the /api/v1/images endpoint instead." The design's original assumption (chat completions with `modalities`) was wrong; design decision 4 has been corrected.
- **Endpoint:** `POST https://openrouter.ai/api/v1/images` with `Authorization: Bearer <LLM_API_KEY>`.
- **Request fields used:**
  - `model`, `prompt` (required);
  - `aspect_ratio: "1:1"`;
  - `quality` (`auto|low|medium|high|xhigh|max`);
  - `output_format` (`png|jpeg|webp|gif`);
  - `response_format: "b64_json"` (the default).
- **Also accepted, unused for now:**
  - `n` (1–10);
  - `input_references` (≤16 image references, https or data URL), which makes style reference images possible later;
  - `output_compression`, `background`, `stream`.
- **Response:** `{ created, data: [{ b64_json, media_type }], usage: { prompt_tokens, completion_tokens, cost, … } }`. `usage.cost` is the charge in USD for the call. Failed (502) generations are not billed.
- **Pricing (catalog, OpenAI provider):** $8/M prompt tokens, $30/M image-output tokens.
- **Measured:** 1024×1024 WebP, `quality: "medium"`, 253 prompt tokens, 1,449 image tokens, **cost $0.044735**.
- **Not available through EU in-region routing.** This doesn't matter here: the prompts contain no personal data.

### Title rendering

The probe used the agreed template shape with the title "Hänsel und Gretel". The image rendered the title correctly, umlaut included, as large storybook lettering in the upper third, with "fabaluna.com" small at the bottom and no other text. The style (gouache and coloured pencil, muted warm palette) was followed, and the characters do not resemble any known adaptation. One sample proves nothing statistically, but it supports keeping the title in the image, with the OCR check as a safeguard.

## Title reader: `openai/gpt-6-luna` (vision)

- Chat completions with an `image_url` data URL and a json response format.
- The prompt asks for every visible text line, transcribed exactly and without spelling correction, as `{ "lines": [...] }`.
- **Result on the probe:** `["Hänsel und Gretel", "fabaluna.com"]`, exactly right. Cost **$0.00017** (1,286 prompt tokens, 23 output tokens).
- Chosen as the default `LLM_MODEL_COVER_OCR`. A stronger model (`openai/gpt-6.2-sol`) is the fallback if decorative lettering defeats it.

## Cost per cover (medium quality)

| Item                  | USD         |
| --------------------- | ----------- |
| Image                 | ≈ 0.045     |
| Title check           | ≈ 0.0002    |
| Alt text (gpt-6-luna) | < 0.0001    |
| **Per attempt**       | **≈ 0.045** |

At the worst case of 3 attempts, that is about $0.14 per cover. A 20-episode book in 3 languages (63 covers) costs about $2.85 at one attempt each.

## Staging verification (task 6.1, 2026-12-02)

- **Deploy:** migration 0008 applied to `fabaluna-db-staging` by `pnpm deploy:staging` (version c0907367). Both `story_i18n` and `chapter_i18n` carry the four cover columns.
- **the-three-little-pigs `en` v1:** title passed on the first attempt; $0.0479. Approved by **Sandman** and published: four files under `covers/en/the-three-little-pigs-*` all return 200 with the right content types; D1 has `cover_version = 1`.
- **On `staging.fabaluna.com/en/stories/the-three-little-pigs`:**
  - a visible `<img>` of the 1200 WebP `?v=1` with the approved alt text;
  - `og:image` pointing at the og.jpg `?v=1`, a 1200×630 card with the whole square and the title fully visible;
  - JSON-LD `image` as an ImageObject (contentUrl, 1200×1200, caption = alt);
  - the disclosure "Illustration generated with AI and reviewed by a person.";
  - player `artworkUrl` pointing at the 512 WebP `?v=1`;
  - `/en/sitemap.xml` declares `xmlns:image` and lists `<image:loc>` under the story URL.
- **the-three-little-pigs `de` v1:** "Die drei kleinen Schweinchen" spelled exactly on the first attempt, with the same characters and style as `en`; $0.0476. Approved by **Sandmann**. Not placed, because the `de` version is still `draft` on staging; `publish` will place it with that version (by design).
- **Still open in 6.1:**
  - the Google Rich Results test (needs a public, indexable URL — at production launch);
  - the lock-screen check on a physical device;
  - book-episode covers on staging;
  - production covers (with the launch deploy).

### Incident: cover blocked by CSP (fixed 2026-12-02)

- **Symptom:** the owner saw a broken image on the staging page, although every curl check returned 200.
- **Cause:** the page CSP had `img-src 'self' data:`, while covers are served from the R2 public bucket (`https://*.r2.dev`), the host `media-src` already allowed for free audio. The same rule also blocked the lock-screen (Media Session) artwork. Local e2e could not catch it, because locally the bucket is same-origin.
- **Fix:** `img-src 'self' data: https://*.r2.dev` in both CSP rules in `next.config.ts`. Regression test: `e2e/covers.spec.ts` "the CSP lets images load from the public bucket host" (every https host in `media-src` must also be in `img-src`).
- **Verified:** redeployed staging (version a3aa530e). In headless Chromium the cover loads at 1200×1200 with no CSP violations.

## Production (task 6.1, 2026-12-02)

- **Deploy:** production deployed DARK (no `ALLOW_INDEXING`; `X-Robots-Tag: noindex, nofollow` and robots `Disallow: /` re-checked) as version a77c78ea, with migration 0008 applied to `fabaluna-db`.
- **Covers:** 10 generated, one per live version: hansel-and-gretel, little-red-riding-hood, cinderella, snow-white and snow-white-and-rose-red, each in `en` and `de`.
  - Every title passed on the first attempt (Hänsel, Rotkäppchen, Aschenputtel, Schneewittchen and Schneeweißchen spelled exactly). Total $0.48.
  - The German run first failed: the hand-bootstrapped de manifests had no `localize` step. Fixed in 2203775, which accepts a live D1 version as approved text.
  - Six alt drafts were over 125 characters and were shortened by hand; the step now flags long drafts when it generates them.
- **Approval:** the owner reviewed all 10, including the Cinderella grave and the Snow White dwarfs, and approved them. Recorded as Sandman (`en`) and Sandmann (`de`).
- **Check:** Chromium at 1440×960 on every page. The cover renders at 1200px natural width, `og:image` is the cover card, JSON-LD carries the ImageObject, the AI-illustration label is present, and there are 0 CSP violations. `/en/sitemap.xml` and `/de/sitemap.xml` each list 5 `<image:loc>`.
- **Still open:**
  - book-episode covers (staging);
  - the Google Rich Results test;
  - the lock-screen artwork on a physical device.
