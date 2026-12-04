## Context

The root address (`src/app/(root)/page.tsx`) is a static, prerendered language chooser: the wordmark as a visible `<h1>`, a tagline, three bullet points, an optional "Continue in …" row, the language rows, a note and the shared footer. Its copy is English (`DEFAULT_LANG`); only each row's lead is in its own language. `DESIGN.md` calls it text-only ("No imagery") and allows exactly one picture in the whole system, the story cover (the Cover Rule).

The language home (`src/app/[lang]/(site)/page.tsx`) is ISR. It shows the `<h1>` tagline, tonight's story and the "More stories" highlights.

The owner generated a front-door illustration in the covers' house style (`pipeline/styles/house.json`): the casts of the ten tales that have covers, gathered on a meadow under a crescent moon around a glowing open book, with "Fabaluna" painted at the top. It is a 1536 × 1024 PNG, 3.8 MB, currently at `~/Downloads/fabaluna.png`. The prompt that produced it follows `pipeline/prompts/cover-image.md`.

The retelling rules (editorial-format "Recognizable modernization") are already binding, and each "about this tale" block states what changed. The Hansel and Gretel blocks (en and de, published on production) say the witch is outwitted and nobody is pushed into the oven. Neither the chooser nor the editorial policy page states these rules.

`fix-site-review-findings` (open; its 6 remaining tasks are owner-gated or deploy steps) already MODIFIES content-catalog "Home page". This change's delta is written on top of that version.

## Goals / Non-Goals

**Goals:**

- The first screen of `/` shows the illustration and still reaches the language rows on a phone without scrolling.
- One reusable "how a story is made" section, rendered in the page's language, on the chooser (English) and on every language home.
- A concrete, true "original vs. ours" example that a parent can check on the story page.
- The editorial policy backs every claim the section makes.
- The illustration's source (prompt and master) lives in the repository and can be regenerated as the cast grows.

**Non-Goals:**

- A mascot or a named Fabaluna character. The moon in the picture has no face, and no character story is written.
- Per-language versions of the illustration. Its only text is the brand name.
- Linking the example to the story page. The chooser is prerendered without the database, and story slugs differ per language. This can be revisited later.
- An audio sample on the front door.
- Any change to the chooser's no-tracking, no-redirect and no-storage rules.

## Decisions

### 1. The illustration is a second sanctioned image, used on the chooser only

`DESIGN.md` gains a "Front-door illustration" rule next to the Cover Rule:

- **Surface:** the chooser only. It never appears on language homes, story pages or as a decoration elsewhere.
- **Frame:** the same frame as a cover: 8px radius, 1px Hairline, no shadow, no overlay.
- **Bedtime:** it is dimmed like a cover. The existing `[data-bedtime="on"] .bedtime-scope img` rule already covers it, because the chooser is a `.bedtime-scope`, so no new CSS is needed.
- **Lettering:** painted in, like the covers.

The Overview's "one sanctioned image surface" bullet, the Language Chooser section and the "Don't decorate" rule are updated to name both images. _Alternative considered:_ putting the picture on the language homes instead. Rejected, because the podcast and cover traffic lands on `/`, and tonight's cover already gives the homes a picture.

### 2. Layout: the picture is wider than the text column

The chooser's outer container widens from `max-w-xl` to `max-w-3xl` (the site's reading-column width). The picture fills that width. Everything below it stays in an inner `max-w-xl` column, so the rows keep their current measure. On phones both widths equal the screen minus padding. The rough budget at 390 × 844: header 68, picture about 239, tagline and statement about 150, suggestion row 88, eyebrow 50, first row 56. That is about 650px, so the first row is in view. The e2e phone check (Decision 7) makes this a test, not an estimate.

The `<h1>` stays "Fabaluna" but becomes visually hidden (`sr-only`). The picture shows the name, and a second visible "Fabaluna" directly under the painted one reads as a duplicate. The text alternative describes the scene and does not repeat the name, so a screen reader announces it once (from the heading).

### 3. Plain `<img>` with same-origin WebP renditions

This follows the covers' design decision 9: no `next/image`. Renditions: `public/front-door/fabaluna.v1-768.webp`, `-1152.webp` and `-1536.webp`, with `srcset`/`sizes="(min-width: 800px) 768px, 100vw"`, `width={1536} height={1024}`, `loading="eager"`, `fetchPriority="high"` (it is the chooser's largest paint), `decoding="async"`.

- **Same origin:** the CSP already allows `img-src 'self'`, and the image does not depend on the pending `media.fabaluna.com` cutover in `fix-site-review-findings`.
- **Version in the file name:** a regenerated picture gets `v2`, so long caching is safe.
- **Size target:** under 250 KB for the 1536 rendition.

_Alternative:_ R2 like the covers. Rejected: the illustration is a build asset that changes with deploys, not pipeline content.

### 4. Source kept under `pipeline/front-door/`, renditions made by a script

- `pipeline/front-door/prompt.md`: the prompt, in the cover-prompt format. It records the house style, the trademark rules and the cast list, and notes that it is updated when a tale's cover joins the cast.
- `pipeline/front-door/fabaluna.v1.png`: the 3.8 MB master. `pipeline/work/` is git-ignored, so the master goes here instead, tracked, because it is the only copy outside the owner's Downloads folder.
- `scripts/generate-front-door.ts` (run manually with `pnpm exec tsx`, like `generate-og-default.ts`): it uses sharp (already a dependency, used by the cover renderer) to write the three WebP renditions and, see Decision 6, the social card.

### 5. One shared section component with a pinned locale

`src/components/home/HowStoriesAreMade.tsx` is a server component that takes `lang` and calls `getTranslations({ locale: lang, namespace: "howMade" })`. Pinning the locale keeps the chooser static: no request-scoped API is touched, which is the same pattern as `ChooserCopy`.

Markup:

- `<section aria-labelledby>` with an overline eyebrow `<h2>` ("How a Fabaluna story is made").
- An `<ol>` of four steps. Each step is a 16px semibold step name followed by one sentence in Body / Ink Secondary.
- The example: a hairline-bordered 8px panel (Paper Tint, no colour) holding two short lines, "In the Grimm tale: …" and "In ours: …", under the tale's name.
- A 44px-tall underlined link to `pagePath(lang, "editorial-policy")`.

On the chooser it sits after the note and before the footer, inside the `max-w-xl` column. On a home it sits after the highlights, with `mt-10` like "More stories". All of it is text and hairlines, so the bedtime remap applies with no new colours.

**Draft English copy** (final wording settled in implementation, then checked against the policy):

1. **The original.** "Every story starts from a public-domain classic, such as the Brothers Grimm, Perrault or Andersen, and its source is named on the story page."
2. **Retold for bedtime.** "We keep the plot and the moments children know, soften fear and violence, and update dated values. Each story's "About this tale" says what we changed."
3. **Checked by a person.** "A native speaker reviews every language version. Until then it is marked "beta"."
4. **Told by a cast of voices.** "A narrator and a voice for each character, all AI voices. No ads, no trackers."

Example: "Hansel and Gretel. In the Grimm tale, Gretel pushes the witch into the oven. In ours, she outwits her with a quick trick, and nobody gets hurt."

**Amendment (implementation):** step 4 drops the draft's "No ads, no trackers." — the editorial policy does not state it, and the section must not claim anything the policy does not state (content-catalog "How a story is made"). The no-ads/no-trackers fact stays where the localization spec sanctions it: the chooser's statement before the list. Step 4 instead points at the disclosure the policy DOES state ("Every story page carries that disclosure").

The step 3 wording is deliberately "reviews … until then it is marked beta", not "before publication". Unreviewed versions are readable as beta (content-catalog "Publication state per language"), and the section must not claim more than the policy does. The German copy mirrors the German "about this tale" block's wording ("ohne dass die Hexe in den Ofen gestoßen wird").

### 6. The default social card becomes a crop of the illustration, if the name survives

The 3:2 picture is cropped to 1200 × 630, anchored to the top so the painted name and the faces stay in and the book's lower edge is lost. The script writes the card, replacing the Playwright-rendered text card and its script (`generate-og-default.ts` is deleted, because the template it renders is no longer the card). **Amendment (implementation):** the card is `public/og-default.jpg` — JPEG q85 mozjpeg, the covers' og-frame encoding — not the `.png` the tasks named: the identical crop as a PNG weighs 2.1 MB, far over a social card's practical budget, while the JPEG is 228 kB. `DEFAULT_OG_PATH` and the four e2e assertions point at the new name. If the owner finds the crop weak, the old card stays and this decision is dropped. That is task 1.4's gate.

### 7. The chooser statement: one sentence, not three bullets

The `chooser.points.*` keys are replaced by `chooser.statement`: "Public-domain classics, retold for children and reviewed by a person. Narrated by AI voices, with no ads and no trackers." The same facts (the localization scenario "What the site is, stated up front") now take one or two lines instead of three list items, which pays for the picture's height. The fuller explanation moves below the list, into the section.

Tests:

- `chooser-copy.test.ts` asserts the new `howMade` keys exist and are non-empty for every enabled language. A language cannot be enabled without them.
- An e2e chooser spec checks:
  - the picture is present, with non-empty alt text, `naturalWidth > 0` and the bedtime filter applied;
  - the `<h1>` is "Fabaluna";
  - the section comes after the language list;
  - on the phone project, the first language row's bounding box is inside the viewport with no scroll.
- An e2e home spec checks that the section renders in German on `/de` and its link goes to the German policy.
- The touch suite adds the policy link.

### 8. The editorial policy gains one paragraph

A new third paragraph in `editorialPolicy.paragraphs` (en, de) says: "A retelling keeps the plot and the moments the tale is known for. It softens fear and violence and updates values that have dated, and the "About this tale" block on each story says what was changed." The page renders the array, so no component change is needed.

## Risks / Trade-offs

- **[The picture slows the first paint on slow phones]** → WebP at most 250 KB, an exact `sizes` value, eager with high priority, and fixed dimensions (no layout shift). If it measurably hurts, the 768 rendition becomes the phone default.
- **[The example stops being true]** If Hansel and Gretel is rewritten or unpublished in a language, the static copy would describe a retelling that no longer exists. → Task 4.2 checks the example against both published blocks. The Non-Goals defer the automatic link. Any later retelling of Hansel and Gretel must re-check this copy; this is recorded in `pipeline/README.md` next to the publish step.
- **[Characters drawn too close to a film version]** The picture was generated under the trademark rules, but a crowd of 30 is easy to under-review. → Task 1.1 is an explicit owner check against every story's checklist in `pipeline/covers/*.json` before the file is committed. The miners and the kids must each number seven.
- **[The cast drifts from the catalogue]** When new tales are published, the picture shows only the first ten. → This is acceptable, because the picture shows characters from the site, not the whole catalogue. The prompt file records the cast so that v2 is a deliberate regeneration.
- **[Archive order]** This delta's "Home page" text includes `fix-site-review-findings`' stable-heading wording. → Archive that change first. If this one is archived first, the stable-heading clause arrives early, which is harmless, but the other change's MODIFIED block would then overwrite this change's added sentence. Task 6.3 states the order.
- **[The German copy has no native review]** It is UI copy, not a story version, so the indexing gate does not apply. It is still the German front door. → Task 4.3 has Sandmann read the German strings before C13 5.2.
