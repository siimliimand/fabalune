## Context

`src/app/page.tsx` is the root language chooser. It renders outside `[lang]`, prerenders at build time, and pins every translation to `DEFAULT_LANG`, which is what keeps it static. It touches no request-scoped API and no data. Its only chrome is the bedtime toggle and the inline bedtime bootstrap.

The `[lang]` layout owns the footer: `nav.footerNote` (the AI-narration line) and six links. It also owns the cookieless `AnalyticsBeacon`. The language homes emit `websiteNode` + `organizationNode` from `src/lib/seo/jsonld.ts`.

The chooser was critiqued in `refine-bedtime-ritual` (Night Shelf character, note contrast fixed). DESIGN.md forbids imagery and decoration on content surfaces.

## Goals / Non-Goals

**Goals:**

- Meet the baseline legal footer requirement and the AGENTS.md AI-label rule on `/`.
- Give a cold visitor the three facts that earn trust (classics retold, human-reviewed, AI voices with no ads or trackers) before they choose.
- Address each language's speakers in their own language within the row they will tap.
- Emit front-door structured data on `/`.
- Keep the page static, untracked, guess-free and image-free.

**Non-Goals:**

- Catalog counts, featured titles or "tonight's story" on the root. These need production data, which a build-time prerender cannot read. They are deferred until the content gate fills the shelf; a later change can add tag-driven revalidation.
- Remembering the last chosen language, or reordering by `Accept-Language`. This is an open owner decision, not part of this change.
- Naming upcoming languages, which would be a public roadmap commitment.

## Decisions

1. **Shared `SiteFooter` component.**
   - Extract the `[lang]` footer markup into `src/components/layout/SiteFooter.tsx({ lang })`. It reads `nav` strings via `getTranslations({ locale: lang, namespace: "nav" })` with the locale pinned explicitly, so it is safe outside `[lang]` (no `setRequestLocale` there).
   - `[lang]/layout.tsx` renders `<SiteFooter lang={lang} />`. The chooser renders `<SiteFooter lang={DEFAULT_LANG} />`, so its links point to `/en/...`.
   - Alternative: duplicating the markup. Rejected because the link list would drift. It already changed once in `add-legal-pages`.
2. **No analytics beacon on `/`.** The beacon stays in the `[lang]` layout, not in `SiteFooter`. The chooser spec says MUST NOT track, and reading the analytics token would also add a runtime binding read to a static page.
3. **Row descriptions come from each language's own catalog.**
   - Each row calls `getTranslations({ locale: link.lang, namespace: "chooser" })` and renders `rowLead` (a new key, defaulting in copy to the existing tagline wording) in a `<span lang={link.lang}>`.
   - Every enabled language must ship `chooser.rowLead`. The existing message-parity check (or a unit test that iterates `ENABLED_LANGUAGES`) enforces it, so enabling a language without copy fails CI.
   - The link keeps `hrefLang`/`lang`. The row becomes two lines (name 18px medium, lead 14px Ink Secondary) and stays at least 56px tall.
4. **"What this is" block in the default language.**
   - Three short lines under `chooser.points.*`, rendered as a plain `<ul>` between the tagline and the eyebrow: Body size, Ink Secondary, hairline-free, no icons.
   - The copy is English because the page chrome is `DEFAULT_LANG`. Speakers of other languages are addressed by their row lead.
   - The AI-voices point is the visible disclosure in the body. The footer line repeats it as chrome, as on every other page.
5. **Structured data on `/`.**
   - Emit `websiteNode({ url: origin, inLanguage: [...ENABLED_LANGUAGES] })` and `organizationNode({ url: origin, description: DESCRIPTION })` via the existing `JsonLd` component.
   - `websiteNode`'s `inLanguage` widens to `string | string[]`, since schema.org allows a list.
   - `getSiteUrl()` is already awaited in `generateMetadata` and falls back to the production constant at build time, so it is safe in the page body too.
6. **Layout.**
   - The vertical centring stays, with the footer pinned below `main` (`flex-1` main, footer after).
   - At phone width the page is: wordmark → tagline → points → eyebrow → rows → note → footer.
   - All new surfaces sit inside `.bedtime-scope`, so the existing bedtime remaps apply. New tonal classes are checked against the bedtime palette in `globals.css`.

## Risks / Trade-offs

- **The page gets longer, so the language rows drop lower on short phones.** Mitigation: the points stay three short lines, and the rows stay in the first viewport at 375×667. An e2e check asserts that the first row is in view.
- **The shared footer changes a layout used by every `[lang]` page.** Mitigation: the extraction is markup-identical. The existing `pages`/`seo` e2e specs cover the footer links on the language tree.
- **Mixed-language page.** `lang` attributes on each row lead keep screen readers and search engines correct. `<html lang>` stays `en`.
