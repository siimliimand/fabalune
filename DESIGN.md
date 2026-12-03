---

name: Fabaluna
description: Ink-on-paper bedtime classics — a quiet, trust-first monochrome UI where color only ever means something.
colors:
ink: "#171717"
ink-secondary: "#404040"
ink-muted: "#525252"
ink-soft: "#737373"
ink-faint: "#a3a3a3"
paper: "#ffffff"
paper-dim: "#fafafa"
paper-tint: "#f5f5f5"
paper-warm: "#faf7ef"
hairline: "#e5e5e5"
hairline-strong: "#d4d4d4"
hairline-warm: "#e7e0d2"
amber-soft: "#fef3c7"
amber: "#92400e"
amber-deep: "#78350f"
green-soft: "#dcfce7"
green-deep: "#14532d"
heart-red: "#dc2626"
error-red: "#b91c1c"
bedtime-bg: "#14110d"
bedtime-text: "#b3a899"
bedtime-text-strong: "#b3a99c"
bedtime-text-muted: "#978d81"
bedtime-border: "#2f2b25"
bedtime-text-secondary: "#a99f92"
bedtime-text-muted-strong: "#a0968a"
bedtime-text-faint: "#8c8275"
bedtime-border-strong: "#353029"
bedtime-border-touch: "#403a35"
bedtime-border-edge: "#70675c"
bedtime-surface: "#1a1611"
bedtime-hover: "#1e1914"
bedtime-chip: "#27231d"
bedtime-button: "#2b251f"
bedtime-amber: "#a8895a"
bedtime-amber-deep: "#af9560"
bedtime-amber-soft: "#272117"
bedtime-green: "#92ae93"
bedtime-green-soft: "#1d271e"
bedtime-red: "#c08a80"
bedtime-red-soft: "#221916"
bedtime-red-border: "#4d2e29"
bedtime-red-solid: "#642721"
bedtime-red-hover: "#702d27"
typography:
display:
fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
fontSize: "30px"
fontWeight: 600
lineHeight: 1.2
title:
fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
fontSize: "24px"
fontWeight: 600
lineHeight: 1.33
headline:
fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
fontSize: "18px"
fontWeight: 600
lineHeight: 1.56
reading:
fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
fontSize: "18px"
fontWeight: 400
lineHeight: 1.625
body:
fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
fontSize: "16px"
fontWeight: 400
lineHeight: 1.5
label:
fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
fontSize: "14px"
fontWeight: 500
lineHeight: 1.43
micro:
fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
fontSize: "12px"
fontWeight: 400
lineHeight: 1.33
overline:
fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
fontSize: "14px"
fontWeight: 600
lineHeight: 1.43
letterSpacing: "0.025em"
rounded:
default: "4px"
lg: "8px"
full: "9999px"
spacing:
1: "4px"
2: "8px"
3: "12px"
4: "16px"
6: "24px"
8: "32px"
components:
button-primary:
backgroundColor: "{colors.ink}"
textColor: "{colors.paper}"
typography: "{typography.label}"
rounded: "{rounded.default}"
padding: "6px 12px"
button-primary-hover:
backgroundColor: "{colors.ink-secondary}"
button-secondary:
backgroundColor: "transparent"
textColor: "{colors.ink}"
typography: "{typography.label}"
rounded: "{rounded.default}"
padding: "6px 12px"
button-secondary-hover:
backgroundColor: "{colors.paper-tint}"
card:
backgroundColor: "transparent"
textColor: "{colors.ink}"
rounded: "{rounded.lg}"
padding: "16px"
input:
backgroundColor: "{colors.paper}"
textColor: "{colors.ink}"
typography: "{typography.body}"
rounded: "{rounded.default}"
padding: "6px 8px"
badge-free:
backgroundColor: "{colors.green-soft}"
textColor: "{colors.green-deep}"
typography: "{typography.micro}"
rounded: "{rounded.default}"
padding: "2px 6px"
badge-paid:
backgroundColor: "{colors.hairline}"
textColor: "{colors.ink-secondary}"
typography: "{typography.micro}"
rounded: "{rounded.default}"
padding: "2px 6px"
badge-beta:
backgroundColor: "{colors.amber-soft}"
textColor: "{colors.amber-deep}"
typography: "{typography.overline}"
rounded: "{rounded.default}"
padding: "2px 8px"
eyebrow:
textColor: "{colors.ink-soft}"
typography: "{typography.overline}"
---

# Design System: Fabaluna

## Overview

**Creative North Star: "The Night Shelf"**

Fabaluna looks like a small, well-kept shelf of bedtime books seen by lamplight. The interface is ink on paper — near-black text on a plain white field — with structure carried entirely by 1px hairlines and quiet tonal steps, never by shadows, imagery, or ornament. The system is deliberately quiet: the story text is the only thing allowed to be prominent, and every chrome element (headers, metadata, filters, badges) recedes a step below it in size or gray. Trust is the aesthetic: the restrained, almost administrative calm of the pages is what makes an AI-narrated product feel reviewed, safe, and dependable in the hands of a parent at bedtime.

Personality lives in two places only. First, in small editorial signals — the uppercase tracking-wide section eyebrows ("Tonight's story", "More stories"), the dot-separated metadata lines, the mandatory disclosure set in 12px gray — which read like a librarian's neat card catalog. Second, in the bedtime theme: a warm, low-lamp dark presentation (`[data-bedtime="on"]`) whose palette sits deliberately below full white, dimming its pictures and holding every color below white so a returning listener never sees a light flash. Color is otherwise banned from decoration: amber, green, and red appear only when they mean something (beta, free, favorite/error).

**Key Characteristics:**

- Ink-on-paper monochrome; the accent is the near-black itself (solid-ink primary buttons)
- Flat by default — zero box-shadows; hairline borders and tonal steps carry all structure
- System font stack only, no webfonts; personality from weight, case, and tracking
- Color is status-only: amber = beta, green = free, red = favorite/error
- One centered reading column (`max-w-3xl`), airy but compact vertical rhythm
- Bedtime mode is a first-class second presentation with its own warm palette and remap table — the default in the evening, switchable from every page's header
- One solid round control: the 56px ink play circle — the thing a sleepy thumb finds
- One sanctioned image pair — the story cover (the Cover Rule) and the chooser's front-door illustration (the Front-door Illustration rule); everything else is text, hairlines, and tiny SVG glyphs

## Colors

A lamplit monochrome: warm near-black ink over white paper, slate-gray steps in between, and three functional hues — an ember amber, a meadow green, a heart red — each reserved for exactly one meaning.

### Primary

- **Ink** (#171717): the voice of the product. Body text, headings, and the solid primary button background (`bg-neutral-900`). The accent of this system is the near-black itself — primary actions are ink-solid blocks with white text, not colored buttons.
- **Paper** (#ffffff): the page field (`--background`). Pure white everywhere except the single Sanctioned Warmth surface (see Named Rules); cards and panels sit directly on it without elevation.

### Secondary

- **Ember Amber** — soft #fef3c7 / base #92400e / deep #78350f: the beta signal. A soft amber chip (`bg-amber-100`, deep text) marks unreviewed language versions next to the title; the base tone colors the beta note line. Amber is the palette's one warm light in the day theme — it never decorates anything that isn't a beta caveat. In bedtime mode amber remaps to a dimmed lamp tone (#a8895a).

### Tertiary

- **Meadow Green** — soft #dcfce7 / deep #14532d: the free badge only. Soft background, deep text, tiny rounded chip at the end of an episode row.
- **Heart Red** (#dc2626): the favorites heart's filled state, and nothing else. Error text uses **Error Red** (#b91c1c) on a soft red panel (bg `#fef2f2`, border #fca5a5) in forms.

### Neutral

The slate-gray ladder (Tailwind `neutral-*`, all load-bearing):

- **Ink Secondary** (#404040): story summaries, about-block text; also the primary button's hover.
- **Ink Muted** (#525252): page leads and secondary body copy.
- **Ink Soft** (#737373): metadata lines, section eyebrows, disclosure, footer — everything that must inform but not compete.
- **Ink Faint** (#a3a3a3): the idle (unfilled) favorites heart.
- **Paper Dim** (#fafafa): the locked-panel background — the one tonal "lift" in the system.
- **Paper Tint** (#f5f5f5): hover wash for secondary buttons and icon buttons.
- **Hairline** (#e5e5e5): card borders, list dividers, footer rule; paid-badge background.
- **Hairline Strong** (#d4d4d4): input and icon-button borders — one step stronger because fingers aim at them.

### The Bedtime Palette

The sanctioned dark presentation (`[data-bedtime="on"]`, applied pre-paint from the listener's persisted choice or, without one, the device's dark-appearance preference or evening clock — see the Evening Default Rule): **Bedtime Background** #14110d (warm near-black), **Bedtime Text** #b3a899 (warm parchment), strong text #b3a99c, muted #978d81, borders #2f2b25 / #353029, hover wash #1e1914. There is no page-wide opacity layer (removed 2026-12-02: it pushed secondary text under WCAG AA): every value is the final rendered color, and pictures are dimmed with `filter: brightness(.7) saturate(.7)` — instantly, no transition. No bedtime text reaches full white — the palette sits deliberately below it. The page's `theme-color` follows bedtime (#14110d), so a phone's address bar is never the one white thing in a dark room.

The full remap ladder lives in `globals.css` (`[data-bedtime="on"] .bedtime-scope …`) and covers every neutral/green/amber/red utility in use — text #b3a99c / #a99f92 / #a0968a / #978d81 / #8c8275, surfaces #1a1611 / #1e1914 / #27231d / #2b251f, borders #2f2b25 → #70675c, green #1d271e + #92ae93, amber #272117 + #a8895a / #af9560, red #642721 + #c08a80. **Primary buttons and form fields keep a drawn edge in bedtime** (3:1 against every bedtime surface, enforced by `tests/unit/contrast.test.ts`): primary buttons lift to #2b251f inside a #70675c border — never a borderless dark chip on a dark card (the 2026-11-28 re-critique's finding).

### Named Rules

**The Color-Means-Something Rule.** Color never decorates. Amber = beta, green = free, red = favorite or error — each hue has exactly one job. A new color may only enter the system carrying a new meaning, never as ornament.

**The Bedtime Remap Rule.** Every color a new surface introduces must have a bedtime mapping in the remap table (`globals.css`, `[data-bedtime="on"] .bedtime-scope …`). A surface that only works in daylight is broken.

**The Sanctioned Warmth Rule.** Daylight paper stays #ffffff on every surface except one: the tonight's-story card on the home page — the product's emotional peak — sits on **Paper Warm** #faf7ef inside a **Hairline Warm** #e7e0d2 border: lamplight hinted, not drawn. Warmth is reserved for that surface exactly as amber is reserved for beta; a second warm surface needs its own named rule, never a quiet extension. In bedtime mode the warm card remaps onto the hover-wash tone (#1e1914) over the standard bedtime border (#353029).

**The Evening Default Rule.** A visitor who never chose gets bedtime mode when the device prefers a dark appearance, or from 19:00 to 06:00 on the device's local clock, decided by the pre-paint bootstrap (`resolveBedtime` in `src/lib/player/bedtime.ts`) before anything is shown. An explicit choice — on or off, made with the header's bedtime control — always wins and is remembered on the device. The appearance preference and the clock are read in the browser only; the server render is the same for everyone. The page never switches theme under an open page when the clock crosses the boundary. `prefers-color-scheme` is only an input to this default — it never styles anything itself.

### Note on OS dark mode

There is no separate `prefers-color-scheme` theme. Content surfaces are authored light-first and their fixed-gray utilities assume Paper. The supported dark experience is bedtime mode — chosen by the listener, or brought by the evening clock or a dark-preferring device when they have not chosen.

## Typography

**Display Font:** system-ui (with `-apple-system`, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif fallbacks)
**Body Font:** the same system stack

**Character:** No brand face, by design — the bedtime slot tolerates zero webfont weight, layout shift, or load failure, so the system voice _is_ the platform voice. All personality is typographic behavior, not typeface: weight steps (400/500/600), the uppercase tracked eyebrows, tabular numerals in the player's clock, and strict size discipline (nothing between 12px and 30px).

### Hierarchy

- **Display** (600, 30px/36px): page titles — story, collection, sign-in, account `<h1>`s, the chooser's wordmark (visually hidden there since the front-door illustration carries the name). One per page.
- **Title** (600, 24px/32px): the catalog's `<h1>` — a list page gets a quieter title than a story page.
- **Headline** (600, 18px/28px): section headings — "Chapters", "About this tale", account sections; also the chooser's language rows (500).
- **Reading** (400, 18px/1.625): the tale text column, `leading-relaxed`. The largest body size; reading is the product.
- **Body** (400, 16px/24px): summaries, leads, default copy. Long leads are capped at `max-w-prose` (~65ch).
- **Label** (500, 14px/20px): buttons, navigation, metadata lines, filter labels — the working size of the interface.
- **Micro** (400–500, 12px/16px): disclosure, durations, badges, footer. Legal-weight text.
- **Overline** (600, 14px, uppercase, +0.025em tracking, Ink Soft): section eyebrows — "Tonight's story", "More stories", "Related stories".

### Named Rules

**The System Voice Rule.** No webfonts. New surfaces express hierarchy with the eight roles above — never by introducing a face, and never with sizes outside the scale.

**The Receding Text Rule.** Each step away from the story drops one size or two gray steps. Metadata never matches body size; body never matches the reading size.

## Layout

One centered reading column: `max-w-3xl` (48rem) with 16px side padding (`px-4`), everything inside `.bedtime-scope`. Inside it, running prose — the story text, the about block, long leads — is capped at `max-w-prose` (~65ch); the detector measured 86–100 characters per line before the cap. Paragraphs wrap with `text-wrap: pretty` (no lone last-line words). Content pages start at `py-4`; utility pages (sign-in, account) breathe at `py-8`. The column is the whole layout — there are no sidebars, heroes, or full-bleed bands.

Vertical rhythm runs on the 4px scale: 4/8/12px inside components (title → meta → summary stacks), 16px card padding, 24–32px between sections (`mt-6`/`mt-8`), 40–48px before major breaks (`mt-10`/`mt-12`, the About block's ruled `my-8`). Grids are card lists: `gap-3` (12px), one column on phones, `sm:grid-cols-2` (640px) from small tablets up. The catalog filter form is the densest surface: `p-3`, two columns at `sm`, four at `lg` (1024px).

Density is "airy but compact": generous between sections, snug inside cards. The page should feel like a well-set book page, not a dashboard.

## Elevation & Depth

Flat by default. There is not one `box-shadow` in the system. Depth is conveyed by hairlines and tonal steps: a card is a 1px Hairline (#e5e5e5) rounded rectangle on Paper; the locked panel gets one tonal lift (Paper Dim #fafafa); a footer is a 1px top rule. Hover deepens or warms — a card's border steps up to #a3a3a3, a button's background washes to Paper Tint — but nothing ever lifts, floats, or casts.

### Named Rules

**The Hairline Rule.** Structure is drawn, not cast. If a design feels like it needs a shadow, it needs a border or a tonal step instead.

**The Hover-Deepens Rule.** Hover responses deepen an existing edge (border #e5e5e5 → #a3a3a3) or tint a surface (#f5f5f5), via `transition-colors`. No transforms, no translate, no scale.

## Shapes

Small radii on a hairline skeleton. Buttons, inputs, selects, and badges use the default 4px radius; cards, panels, and the filter form use 8px (`rounded-lg`). The only circle in the system is the player's 56px play/pause button (`rounded-full`, solid Ink with a 1px Ink edge) — roundness and the one solid round fill are reserved for the control a sleepy parent taps by feel. Badges are tiny rounded rectangles, never pills. Corners are the only geometry: no decorative shapes, no dividers thicker than 1px, no imagery beyond the two sanctioned pictures (the Cover Rule and the Front-door Illustration rule). Icons are plain SVG glyphs (play/pause bars, replay arrow, heart, the bedtime crescent) drawn in `currentColor`.

## Components

### Buttons

- **Shape:** gently rounded rectangles (4px radius), quiet size — 14px medium text, 6px×12px padding. Every button and link-button a thumb uses on a phone reaches a 44px hit area (`min-h-11`).
- **Primary:** solid Ink (#171717) with Paper text (`bg-neutral-900 text-white text-sm font-medium rounded px-3 py-1.5`); hover deepens to #404040; disabled fades to 50% opacity. Used for the one committed action on a surface ("Send sign-in link").
- **Secondary / Ghost:** transparent with a 1px Hairline Strong border, same metrics; hover washes Paper Tint. Used for optional actions (the bedtime control, the phone catalog's "Filter" disclosure, Google sign-in).
- **Play circle:** 56px solid Ink circle with Paper glyph (24px) and a 1px Ink edge, hover Ink Secondary; `aria-label` mandatory (it replaces browser media chrome). In bedtime it lifts to #2b251f inside its #70675c edge, like every primary button. The one solid round control in the system.

### Badges & Chips

- **Free badge:** Meadow Green soft/deep chip, 12px medium, 2px×6px padding, 4px radius — end of an episode row.
- **Paid badge:** Hairline background with Ink Secondary text, same chip — visually quieter than Free, on purpose.
- **Beta label:** Ember Amber soft chip with deep amber overline-style text (uppercase, tracked, semibold) beside the page title, plus a base-amber note line below.

### Cards / Containers

- **Corner Style:** 8px radius.
- **Background:** transparent on Paper (no fill); the locked panel is the exception at Paper Dim.
- **Shadow Strategy:** none — see Elevation & Depth.
- **Border:** 1px Hairline (#e5e5e5); hover steps to #a3a3a3 with `transition-colors`.
- **Internal Padding:** 16px.
- **Anatomy:** semibold 16px title (plain link, hover underline) → 14px Ink Soft meta line joined by " · " separators (type, ages, minutes) → 14px Ink Secondary summary.

### Covers (the Cover Rule)

The story cover is the one picture the system sanctions. It is a content image, never decoration, and it follows five rules:

- **Surfaces:** a listing thumbnail (512 px square, full card width, above the title), the tonight's-story card (above the details on phones, a 14rem column from `sm` up), and the story page (full reading-column width, above the player — the owner's decision of 2026-12-02, reconfirmed: the cover stays above the player on every device). Nowhere else.
- **Frame:** 8px radius, 1px Hairline, no shadow, no overlay, no caption inside the frame. Alt text is required.
- **Bedtime:** covers are dimmed and desaturated (`brightness(.7) saturate(.7)`), instantly. A cover is never the brightest thing on a bedtime screen.
- **Placeholder:** a story without a cover shows a flat, borderless tile of the same square in the Hairline tone (#e5e5e5; bedtime #27231d) with the title in 18px semibold Ink Secondary — system face, no gradient, no serif, no text shadow — so the layout stays even and the contrast is a plain text pair.
- **Lettering is part of the cover:** the pipeline paints the title and the `fabaluna.com` author line into the image, like a printed book cover, and the same file serves the site, social cards and image search. This is the owner's choice (2026-12-02); no text-free rendition.

### The Front-door Illustration

The chooser's picture is the second sanctioned image, added by refine-chooser-front-door. Like the cover, it is a content image — the casts of the site's published tales gathered under the crescent moon with "Fabaluna" painted in — never decoration, and it follows four rules:

- **Surface:** the language chooser only (`/`). It never appears on language homes, story pages, or as a decoration anywhere else — the homes have tonight's cover, and no third image surface exists.
- **Frame:** the same frame as a cover — 8px radius, 1px Hairline, no shadow, no overlay, no caption inside the frame. Fixed 3:2 dimensions (1536 × 1024 intrinsic) so the layout never jumps; `srcset` renditions from `public/front-door/` keep the file lean.
- **Bedtime:** dimmed and desaturated like a cover — the shared `[data-bedtime="on"] .bedtime-scope img` rule covers it, because the chooser is a `.bedtime-scope`. No new CSS may be added for it.
- **Lettering is painted in:** "Fabaluna" is part of the image, in the covers' hand-lettered storybook serif. The page's `<h1>` stays "Fabaluna" for screen readers but is visually hidden — the picture carries the name, and a second visible wordmark under the painted one would read as a duplicate. The alt text describes the scene and does not repeat the name.

The master and its regeneration prompt live in `pipeline/front-door/` (tracked — design decision 4); a regenerated picture is a deliberate `v2` with new rendition names, so long caching stays safe.

### Inputs / Fields

- **Style:** 4px radius, 1px Hairline Strong (#d4d4d4) border, transparent or Paper background, 6px×8px padding; 14px text in dense rows, 16px in the filter grid.
- **Focus:** the platform focus ring (no custom override — the system never restyles focus, accessibility beats styling). Checked 2026-12-02: the platform ring stays visible on the dark selects.
- **Edge:** fields and selects use 1px Ink Soft (#737373, 4.7:1 on Paper) so the boundary alone identifies them (WCAG 1.4.11); in bedtime #70675c.
- **Error:** 14px Error Red (#b91c1c) line with `role="alert"`; the form-level error sits on a soft red panel with a red hairline border.

### Navigation

Header is a centered row that wraps below ~340px: the wordmark ("Fabaluna", 18px semibold) left; right, the 14px links with 12px gap and hover underline, then the **language control** and the **bedtime control** — a Secondary button with the crescent glyph (filled when on) and the word "Bedtime" from `sm` up, glyph-only on phones, `aria-pressed` carrying the state. It is on every public page, the chooser included: a parent can dim the site before the first story. The **language control** sits just before it: the same Secondary button (44px minimum) showing the current language's two-letter code, a native `<details>` disclosure (works without scripts) opening a hairline-bordered 8px-radius panel of the OTHER enabled languages — each named in its own language — and, after a hairline, "All languages" → the chooser. Nothing is stored. Story pages add one 14px Ink Soft line under the title meta, "Also in Deutsch", linking the same story's published, reviewed versions in other languages. Footer: 1px top Hairline, 12px Ink Soft, underlined links that lose the underline on hover. Breadcrumbs: 14px Ink Soft joined by "/" separators, current page plain.

### Signature Component: the Bedtime Player

Text-first — no bytes flow until play. Two rows, compact (owner-approved 2026-12-03). The main row: the 56px play circle, and beside it a stack — a full-width range slider (32px tall, `accent-current`, so the seek bar inherits the text color) with a 14px tabular-numeral clock in Ink Muted, over the 12px Ink Soft AI-narration disclosure. At rest the clock shows the narration's known length alone ("12:00"), never "0:00 / 0:00"; once playing, "m:ss / m:ss". Under a 1px Hairline, a quiet toolbar: borderless skip glyphs (circular arrow + "15", 44px hit area, hover Paper Tint) left; right, the sleep timer and "music after the story" as **chip selects** — a 32px hairline chip (Ink Soft edge, 4px radius) showing a glyph (crescent / note), the label from `sm` up, the chosen value in 14px medium and a chevron (plus "· m:ss" while the sleep timer runs); the native `<select>` lies transparent over a 44px hit area, so the platform picker and the accessible name are untouched. The chip draws a 2px outline when its select has keyboard focus — the one place the system draws focus itself, because the real control is invisible. The bedtime control lives in the header, not here. On `[data-bedtime="on"]` every color rides the remap table; the play circle's edge is #70675c (3:1), so it is found by its outline as well as its glyph.

On the home page the player sits inside the tonight's-story card: tonight's tale starts with one tap, no navigation.

**The good-night close.** When a tale plays to its natural end, the slider row gives way to one 16px Ink Secondary line — "The end. Good night." — announced politely, and the play circle becomes "Listen again" (replay glyph) without losing focus. Nothing scrolls, nothing starts, no recommendation is pushed forward. A sleep-timer stop is a pause, not an ending. On the tale page the about block follows the story, and related stories come last.

### The Language Chooser

The site's front door at `/`: the front-door illustration first (the Front-door Illustration rule — cover frame, 3:2, wider than the text column), then, in an inner reading column, the visually hidden "Fabaluna" wordmark (`<h1>`, the picture carries the name), one line of purpose (18px Ink Secondary) and one plain sentence saying what the site is — public-domain classics retold for children and reviewed by a person, narrated by AI voices, no ads or trackers (Body, Ink Secondary; the old three bullet points became this sentence). Then an overline eyebrow and the languages as full-width shelf rows — at least 56px tall, the name in its own language (18px medium) over a one-line lead written in that language (14px Ink Secondary), a hairline above and below each, an Ink Soft "→", hover Paper Tint. The note below is 14px Ink Soft. On a device that prefers an enabled language, one outlined 56px "Continue in …" row (written in that language, unhidden on the device — never a redirect) sits above the list. After the list, the note, then the "How a story is made" section (below) closes the column before the shared footer (AI-narration disclosure + legal links, no analytics beacon). Vertically centered on tall screens; the bedtime control sits top right. The outer container widens to `max-w-3xl` for the picture; everything under it stays in the `max-w-xl` column — on a phone the first language row must be visible without scrolling.

### How a Story Is Made

One shared section (a server component taking the page's language) on the chooser and, after the highlights, on every language home. All text and hairlines, so bedtime remaps with no new colours:

- **Eyebrow:** overline `<h2>` (14px semibold uppercase, tracked, Ink Soft) — "How a Fabaluna story is made".
- **Steps:** an `<ol>` of four steps, each a 16px semibold step name over one sentence in Body / Ink Secondary.
- **Example:** a hairline-bordered 8px panel (Paper Tint, no colour) holding the tale's name and two short lines — "In the Grimm tale: …" / "In ours: …" — one concrete example that a published "about this tale" block backs up.
- **Link:** a 44px-tall underlined link to the editorial policy in the same language. The section must not claim anything the policy does not state.

## Do's and Don'ts

### Do:

- **Do** give every new color a bedtime remap entry in `globals.css` (the Bedtime Remap Rule) — new surfaces ship dark-ready.
- **Do** keep bedtime text below full white; the ceiling is #b3a99c (strong text), and every text pair at 4.5:1 or better.
- **Do** use the " · " dot separator for metadata lines, and 14px Ink Soft for them.
- **Do** use overline eyebrows (14px semibold uppercase, tracked, Ink Soft) to open a section.
- **Do** draw structure with 1px hairlines (#e5e5e5 surfaces, #d4d4d4 touchable) and Paper Dim tonal steps.
- **Do** keep the disclosure line 12px Ink Soft on every page that plays audio — it is mandatory and part of the visual system.
- **Do** use `tabular-nums` for any time or count that updates in place.
- **Do** show lengths from the finished narration when one exists (cards, tonight's card, meta lines, chapter rows) — the estimate is only the fallback.
- **Do** give every phone-tappable control a 44px hit area — header, breadcrumb, footer, "Also in" and collection links included (the text stays where it is; the area grows).

### Don't:

- **Don't** add box-shadows, gradients, transforms, or motion curves — hover deepens a border or tints a background, nothing else.
- **Don't** introduce a webfont, a new type size, or colored text that isn't amber/green/red with its assigned meaning.
- **Don't** brighten the bedtime palette or add full-white/near-white elements to it.
- **Don't** build a second dark theme on `prefers-color-scheme` — bedtime mode, driven by the listener's persisted choice or the Evening Default Rule (which does read the device's dark preference), is the sanctioned dark presentation.
- **Don't** decorate content surfaces with imagery, illustration, or iconography beyond the plain SVG glyphs (play/pause, replay, heart, crescent) and the two sanctioned pictures — the story cover (the Cover Rule) and the chooser's front-door illustration (the Front-door Illustration rule); every other page is text on paper.
- **Don't** show a cover without its bedtime treatment, or give the cover placeholder a gradient, serif face, or text shadow.
- **Don't** add a second solid round control — the play circle is the only one.
- **Don't** widen the reading column beyond `max-w-3xl` or let prose exceed `max-w-prose` without a measured reason.
- **Don't** put the free badge's green on anything but "free", or amber on anything but beta.
