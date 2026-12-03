## Why

The root address is where podcast listeners and cover-image visitors arrive first (every episode ends with "fabaluna.com", and every cover has it painted in), but today it is a plain text page that looks like any other story site. Fabaluna already does something most classic-story sites do not: each retelling keeps the moments children know, softens fear and violence on purpose, and the "about this tale" block says exactly what was changed. The front door never says so. This change gives the site a face and uses the first visit to show that difference, before launch (C13 5.2) brings the first real traffic.

## What Changes

- **Front-door illustration on the language chooser.** One painted, wide picture in the covers' house style: the characters of the published tales gathered under a crescent moon, with "Fabaluna" painted in. It sits above the tagline. It is the site's second sanctioned image, used on the chooser only. It gets the covers' bedtime dimming, a text alternative, and a fixed size so the layout does not jump. The visible "Fabaluna" heading stays in the markup for screen readers and is hidden visually, because the picture carries the name.
- **A shorter statement before the language list.** The three bullet points become one plain sentence that still says, before the list, that the stories are public-domain classics retold for children, reviewed by a person, and narrated by AI voices, with no ads and no trackers. On a phone, the first language row stays visible without scrolling.
- **"How a Fabaluna story is made", after the language list.** Four short steps: the original public-domain source; the retelling for ages 3–8 (keep the iconic moments, soften fear and violence, update dated values); review by a native speaker; narration by a cast of AI voices. It includes one concrete "the original vs. ours" example, taken from a published "about this tale" block (Hansel and Gretel: in the Grimm tale Gretel pushes the witch into the oven; in ours she outwits her and nobody gets hurt). It links to the editorial policy.
- **The same section on each language's home page**, in that language, after the story highlights. A German visitor reads it in German, and visitors who arrive from search see it too.
- **The editorial policy states the retelling rules.** It gains a paragraph on what a retelling keeps, what it softens and where the changes are disclosed, so the page the new section links to backs up its claim.
- **The front-door image's prompt and master file are kept in the repository**, so it can be regenerated when the cast grows. The default social image is replaced by a crop of the illustration if the crop keeps the painted name readable.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `localization`: the "Language chooser" requirement gains the front-door illustration, the one-sentence statement (replacing the itemized one) and the "how a story is made" section with its concrete example after the list. The phone rule (first language row visible without scrolling) becomes a scenario.
- `content-catalog`: a new "How a story is made" requirement defines the section (four steps, one example backed by a published tale, a link to the editorial policy). The "Home page" requirement (as modified by `fix-site-review-findings`) gains the section after the highlights.
- `seo-discovery`: the "Editorial identity" requirement adds that the editorial policy states the retelling rules (what is kept, what is softened, where the changes are disclosed).

## Impact

- **Code:** `src/app/(root)/page.tsx` (chooser layout), `src/app/[lang]/(site)/page.tsx` (home section), a new shared server component for the "how a story is made" section, `src/app/[lang]/(site)/editorial-policy/page.tsx` (one paragraph via messages), `src/app/globals.css` (the illustration's bedtime filter), `src/messages/en.json` and `de.json`.
- **Assets:** responsive WebP renditions of the illustration in `public/`, served same-origin (the CSP already allows `img-src 'self'`), plus the master PNG and its prompt tracked under `pipeline/`. `public/og-default.png` may be replaced.
- **Design system:** `DESIGN.md` gains a "Front-door illustration" rule next to the Cover Rule and updates the Overview, the Language Chooser section and the Don'ts. Without this the change contradicts the documented "no imagery" rule.
- **Tests:** `tests/unit/chooser-copy.test.ts` (new keys in every enabled language), e2e chooser/home specs (image present with alt text, bedtime dimming, first row in view on a phone, section present on both pages), the touch-target suite for the new link.
- **Docs:** `docs/implementation-plan.md` §9.2 (the two capabilities gain this change) and `docs/status-log.md`.
- **Roadmap:** a Stage 1 polish change outside the §10 list, like `fix-site-review-findings`. It does not depend on a later gate. It should land before C13 5.2 so the first indexed version of `/` carries it. The German strings are UI copy, not a story version, but they are shown to Sandmann before launch.
