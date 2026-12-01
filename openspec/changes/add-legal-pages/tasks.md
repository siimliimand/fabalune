## 1. Foundations

- [x] 1.1 Reserve the four segments in `src/lib/sections.ts` (`terms`, `privacy`, `refund`, `imprint`) and update the module comment; unit pin extended
- [x] 1.2 Message namespaces in `src/messages/en.json`: `terms`, `privacy`, `refund`, `imprint` (title + intro paragraphs + `sections: [{heading, paragraphs}]`), one operator block in `imprint` with visibly bracketed placeholder fields, footer labels in `nav`
- [x] 1.3 Footer in `src/app/[lang]/layout.tsx`: links to the four pages after the existing about/editorial-policy links

## 2. Pages

- [x] 2.1 `src/app/[lang]/terms/page.tsx` — literal page per the about/editorial-policy pattern (generateStaticParams `[]`, `dynamicParams = true`, `isLang` guard, `setRequestLocale`, sectioned rendering, `socialMetadata` canonical)
- [x] 2.2 `src/app/[lang]/privacy/page.tsx` — same pattern; ends with the rights section (self-service deletion + contact email)
- [x] 2.3 `src/app/[lang]/refund/page.tsx` — same pattern; states Paddle as merchant of record, the 14-day money-back guarantee and the statutory withdrawal right
- [x] 2.4 `src/app/[lang]/imprint/page.tsx` — same pattern; renders the operator block with visibly marked placeholders and the contact email; a page-level comment names the owner step (fill before the Paddle application)

## 3. Discovery

- [x] 3.1 `src/lib/seo/sitemap-xml.ts` static list gains the four addresses; unit pins updated to assert the legal pages by URL (not array position)
- [x] 3.2 Sitemap workers/e2e coverage updated where the static-page set is asserted; canonical + `X-Robots-Tag` posture verified for a legal page

## 4. Local verification

- [x] 4.1 `e2e/pages.spec.ts`: terms/privacy/refund/imprint render (200, title, footer links present), `/en/xx`-style unknown-language 404 behaviour unchanged
- [x] 4.2 `pnpm check` green (biome + tsc + unit + workers + e2e + device matrix); bundle budget re-checked

## 5. Staging + close-out

- [ ] 5.1 CI + staging deploy green; sweep: the four pages 200 on staging with canonical + sitemap entries, footer links on a story page, imprint placeholders visibly marked, sitemap includes them, noindex posture otherwise unchanged
- [x] 5.2 Runbook: legal-pages section or launch-checklist rows — owner fills the imprint placeholders and reviews all four pages of copy before the Paddle live application; README/docs index row if a doc is added
