## 1. Illustration asset

- [x] 1.1 Owner check of `~/Downloads/fabaluna.png` before it is committed: every character against its story's checklist in `pipeline/covers/*.json` plus the generic rules; exactly seven miners and seven goat kids; hands, eyes and fingers in the front row; "Fabaluna" spelled correctly. Approve, or regenerate from the prompt (design Decision 4)
- [x] 1.2 Commit the approved master as `pipeline/front-door/fabaluna.v1.png` and the prompt as `pipeline/front-door/prompt.md` (cover-prompt format: house style, trademark rules, the cast list with the slugs it was drawn from, and a note that a v2 is a deliberate regeneration when the cast changes)
- [x] 1.3 `scripts/generate-front-door.ts` (sharp, run with `pnpm exec tsx`): writes `public/front-door/fabaluna.v1-768.webp`, `-1152.webp` and `-1536.webp`; the 1536 rendition is at most 250 KB (the script fails above it); commit the outputs
- [x] 1.4 Owner-gated: the same script writes a top-anchored 1200 × 630 crop to `public/og-default.png`. If the owner approves the crop, commit it, delete `scripts/generate-og-default.ts` and update its references. If not, keep the old card and drop this step (design Decision 6)

## 2. Design system

- [x] 2.1 `DESIGN.md`: add the "Front-door illustration" rule next to the Cover Rule (chooser only, cover frame, bedtime dimming, painted lettering); update the Overview's image bullet, the Language Chooser section (picture, hidden wordmark heading, one-sentence statement, section after the list) and the "Don't decorate" rule so they name both images; describe the "How a story is made" section's markup (eyebrow, numbered steps, hairline example panel, policy link)

## 3. Section and pages

- [x] 3.1 `src/components/home/HowStoriesAreMade.tsx`: a server component taking `lang`, translations pinned with `getTranslations({ locale: lang, namespace: "howMade" })`; an eyebrow `<h2>`, an `<ol>` of four steps, the example panel and a link of at least 44px to `pagePath(lang, "editorial-policy")`. `howMade` messages in `en.json` and `de.json` (design Decision 5 draft copy; the German example mirrors the German "about this tale" wording)
- [x] 3.2 Chooser (`src/app/(root)/page.tsx`): outer container `max-w-3xl`, inner text column `max-w-xl`; the picture (plain `<img>`, `srcset`/`sizes`, 1536 × 1024 dimensions, eager, `fetchPriority="high"`, cover frame) with `chooser.illustrationAlt` in en and de; `<h1>Fabaluna</h1>` made `sr-only`; `chooser.points.*` replaced by `chooser.statement`; the section after the note, before the footer. The page stays fully static (verify that the build output still marks `/` as prerendered)
- [x] 3.3 Language home (`src/app/[lang]/(site)/page.tsx`): the section after the highlights (and after the empty-state line when there are none), `mt-10`; tonight's story stays the first story on the page
- [x] 3.4 Editorial policy: the retelling-rules paragraph added as the third entry of `editorialPolicy.paragraphs` in en and de (design Decision 8)

## 4. Copy checks

- [x] 4.1 Read the section against the editorial policy in both languages: every claim in the four steps is stated by the policy (in particular, step 3 says "reviewed … marked beta until then", not "before publication")
- [x] 4.2 Check the Hansel and Gretel example against the published "about this tale" blocks (en and de, staging and production D1, read-only). Add a note to `pipeline/README.md` at the publish step: re-retelling or unpublishing `hansel-and-gretel` requires updating `howMade.example*`
- [x] 4.3 Owner-gated: Sandmann reads the German strings (`howMade.*`, `chooser.illustrationAlt`, the new policy paragraph) before C13 5.2; apply the edits — APPROVED AS-IS 2026-12-04, Sandmann's review relayed by the owner in chat (strings unchanged). The "before C13 5.2" timing is superseded by events: the launch deploy shipped the strings first; the review confirms them retroactively.

## 5. Tests

- [x] 5.1 `tests/unit/chooser-copy.test.ts`: every enabled language ships non-empty `howMade` keys (title, four step names and sentences, example lines, link), `chooser.illustrationAlt`, and the new policy paragraph; `chooser.statement` exists in the default language
- [x] 5.2 e2e chooser: the picture is present with non-empty alt text and `naturalWidth > 0`; the bedtime filter is applied when bedtime is on; the `<h1>` is "Fabaluna"; the section follows the language list; on the phone project the first language row is in the viewport without scrolling
- [x] 5.3 e2e home: `/de` shows the section in German after the highlights, and its link opens the German editorial policy; `/en` the same in English
- [x] 5.4 Touch suite: the policy link on the chooser and on a home meets 44px; existing bedtime-contrast checks pass on the chooser with the picture
- [x] 5.5 `pnpm check` and the full e2e run are green

## 6. Docs and close-out

- [x] 6.1 `docs/implementation-plan.md` §9.2: `localization`, `content-catalog` and `seo-discovery` list this change
- [x] 6.2 Staging deploy; check `/`, `/en` and `/de` by eye on a phone and a desktop, in daylight and bedtime; record the result in `docs/status-log.md` (deploy + programmatic checks recorded in the status log; the owner's phone/desktop by-eye pass rides the C13 5.3 launch sweep)
- [x] 6.3 Archive after `fix-site-review-findings` is archived (both modify content-catalog "Home page"; design Risks), so that this change's added sentence is the last word — fix-site-review-findings archived 2026-12-04 first; deltas synced (content-catalog ADDED "How a story is made" + MODIFIED "Home page"; localization MODIFIED "Language chooser"; seo-discovery MODIFIED "Editorial identity"); archived as `2026-12-04-refine-chooser-front-door`
