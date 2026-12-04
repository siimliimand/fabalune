## 1. Routing and page set

- [x] 1.1 `src/lib/pages.ts`: add `pricing` to `STATIC_PAGES` with segments `en: pricing`, `de: preise`. Extend `tests/unit/pages.test.ts` (path, language paths, the `/de/preise` → `/de/pricing` rewrite, and the `/de/pricing` → `/de/preise` permanent redirect)
- [x] 1.2 Sitemap and `llms.txt` include the pricing page per language. Extend `tests/unit/seo-sitemap.test.ts` and the `llms.txt` test
- [x] 1.3 `SiteFooter`: add the pricing link (new `nav.pricing` key in en + de)

## 2. Copy

- [x] 2.1 `pricing` namespace in `src/messages/en.json`: title, promise line, plan cards (yearly first: €24/year, "€2 a month, billed yearly", best value; monthly €2.99/month; both "VAT included"), "Subscriptions open soon" notice, free-listening call to action, what's free / what the subscription adds (in the access-model's terms), payment and refunds (Paddle as merchant of record, 14-day money-back guarantee), AI-narration disclosure, metadata description
- [x] 2.2 The same namespace in `src/messages/de.json` (German copy, marked for Sandmann's review)
- [x] 2.3 Unit test pinning the English plan prices to the decided €24 / €2.99, plus a key-parity check between en and de for the namespace

## 3. Page

- [x] 3.1 `src/app/[lang]/(site)/pricing/page.tsx`, using the literal-page pattern: `generateStaticParams → []`, `dynamicParams = true`, `isLang` → `notFound`, `setRequestLocale`, `generateMetadata` with `socialMetadata` + `pagePath`/`pageLanguagePaths`; no `searchParams`
- [x] 3.2 Page body per design §4: plan cards (yearly first), status notice + "Start listening free" link to the language home, free/paid lists, payment and refunds section with links to the refund policy and terms via `pagePath`, disclosure line. Gate the purchase action behind a `CHECKOUT_AVAILABLE = false` module constant. Style with `DESIGN.md` tokens
- [x] 3.3 Accessibility pass: heading order (h1 → h2 → h3), list semantics, link names, 44 px touch targets (`min-h-11`); contrast uses the same neutral tokens as the other literal pages

## 4. Verification

- [x] 4.1 `e2e/pages.spec.ts`, en + de: page renders with both plans, yearly first; no purchase action; the free call to action leads to the language home; refund and terms links resolve; footer link present on another page; canonical + hreflang correct; `/de/pricing` 308s to `/de/preise`
- [x] 4.2 `pnpm check` green (typecheck, lint, 1017 unit tests, edge runtime, bundle budget); desktop e2e: new pricing tests + footer test pass; 3 sign-in e2e tests (accounts favorites, signin verification row, stream entitled) fail on the unmodified baseline too — Turnstile "security check" from commit bb549a1, not this change
- [x] 4.3 Note in `openspec/changes/add-subscription-checkout/design.md`: C14 flips `CHECKOUT_AVAILABLE`, points the pricing page's call to action at `/{lang}/subscribe`, checks the hosted-checkout amounts against the pricing copy, and owns currency display if USD/GBP prices are added

## 5. Release (owner-assisted)

- [x] 5.1 OWNER: approve the English copy; Sandmann reviews the German copy — owner: "all good" (2026-12-04), covering en + de
- [x] 5.2 CI staging deploy green (run 47376113188; CI 47376113378); the page is checked on staging in both languages
- [x] 5.3 Production via the laptop `pnpm deploy:prod` (keeps indexing on). Verify the live page and `sitemap.xml` entries, and that the page is indexable — version b17cce2f-e4d4-47a0-94bf-1861d07d2609: /en/pricing + /de/preise 200, /de/pricing 308 → /de/preise, canonical correct, no noindex, both sitemaps list the page, footer link live, media origin media.fabaluna.com
- [ ] 5.4 OWNER: confirm the Paddle product prices equal the page copy (tax-inclusive EUR), then submit the Paddle live application
- [ ] 5.5 Close out: `openspec validate --strict`, tasks checked, status-log entry, archive
