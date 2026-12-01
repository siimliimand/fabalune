## Why

The root address is the site's most-linked page: brand searches, backlinks, and every shared "fabaluna.com" land on it. Today it shows the wordmark, one English tagline, the language rows and a "more languages" note. Three problems follow from that:

- **It breaks binding rules.**
  - The legal spec requires the footer with the terms, privacy, refund and imprint links on every page. The chooser has no footer.
  - The AI-narration disclosure (AGENTS.md: "everywhere"; EU AI Act Art. 50) appears nowhere on it.
- **It is thin for a first visit.** A parent arriving cold learns nothing about what Fabaluna is, or why to trust it, before choosing a language.
- **It addresses everyone in English only,** even the German parent it is meant to route.

This should land before the launch deploy (`launch-free-mvp` 5.2), when the root becomes indexable and starts receiving traffic.

## What Changes

- **Each language row speaks its own language.** Under each language name, a one-line description in that language (from that language's existing UI strings).
- **A short "what this is" block** before the language list, with three plain points:
  - classic public-domain tales retold for children;
  - every retelling reviewed by a person before publication;
  - narrated by AI voices, with no ads, no trackers and no child profiles.
- **The site footer on the chooser:**
  - the AI-narration disclosure line;
  - About, Editorial policy, Terms, Privacy, Refunds and Imprint, linked to the default language's pages.
  
  The footer is shared with the language tree, so the two cannot drift.
- **Organization and website structured data** on the root, the same nodes the language homes already emit.
- **Unchanged:**
  - The chooser stays fully static.
  - It still lists exactly the enabled languages.
  - It still does not guess the visitor's locale, redirect, or track (no analytics beacon).
  - It carries no imagery.
- **DESIGN.md** "The Language Chooser" section records the new composition, and the `.impeccable/design.json` sidecar is regenerated if it describes the chooser.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `localization`: **Language chooser** gains:
  - per-language descriptions in each language's own words;
  - the "what this is" statement, including the AI-voice disclosure.
- `seo-discovery`: **ADDED: Front-door structured data.** The root and each language home declare organization and website data.

The legal footer is already a baseline requirement (`legal`: "Legal pages reachable and discoverable"), so the chooser now meets it without needing a delta.

## Impact

- **Code:**
  - `src/app/page.tsx` (chooser composition, footer, JSON-LD).
  - A new shared `src/components/layout/SiteFooter.tsx`, extracted from `src/app/[lang]/layout.tsx`, which then uses it.
  - `src/messages/en.json` and `de.json`: new `chooser.*` keys (`about` block points; `rowLead` reuses or extends `tagline`).
- **No data access, no new dependencies, no CSP or caching change.** The page still prerenders at build time.
- **Tests:**
  - e2e `smoke` and `seo` specs: chooser lists the enabled languages with their own-language lines, footer legal links resolve, the AI disclosure is present, JSON-LD parses, and there is no analytics beacon on `/`.
  - The bedtime e2e spec still covers the chooser.
- **Docs:** DESIGN.md chooser section; the `localization` and `seo-discovery` specs on archive.
