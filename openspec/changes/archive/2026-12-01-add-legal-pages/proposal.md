## Why

The site collects personal data on production today (account emails, favorites, progress, digest opt-ins) and is days from a public launch and a payment-provider application — but it has no terms of service, no privacy policy, no refund policy and no imprint. The plan (§11 week 2, new-site-plan §10) and the 2026-12-01 audit both flag these as owed: C03 (`add-validation-landing`) bundled them with the landing-page work that is still blocked on owner validation decisions, so the legal pages never got an owning change. This change owns exactly the legal-pages portion of C03; the landing/listening-test portion stays owed separately.

## What Changes

- Four public literal pages beside `/about` and `/editorial-policy`: `/[lang]/terms`, `/[lang]/privacy`, `/[lang]/refund`, `/[lang]/imprint` (English copy in message namespaces; the site is English-only today).
- The pages follow the existing literal-page pattern exactly: static segment wins over the validated `[section]`, names reserved in `RESERVED_PAGE_SEGMENTS`, canonical + social metadata, listed in the per-language sitemap, linked from the site-wide footer.
- Terms: Estonian law governs (owner decision 2026-12-01); accounts are for adults; AI-narration and public-domain-source disclosures restated.
- Privacy policy: a plain-language statement of the `privacy-security` engineering rules — what is collected, what is never collected (no trackers, no ads, no child data), where data lives (EU), self-service deletion and the contact address.
- Refund policy: Paddle stays Merchant of Record; voluntary 14-day money-back on a first subscription purchase plus the statutory EU withdrawal right (owner decision 2026-12-01).
- Imprint: operator identity block with clearly marked placeholders (`[Owner legal name]`, `[address]`…) the owner fills before the Paddle application; `hello@fabaluna.com` as the contact; Estonia named as the place of establishment.
- **No** behaviour of existing requirements changes: sitemap inclusion, footer linking and metadata reuse existing `seo-discovery` requirements as-is.

## Capabilities

### New Capabilities

- `legal`: the four consumer-facing legal pages (terms, privacy policy, refund policy, imprint), their addresses, their reachability from every page, and the placeholder discipline that keeps unfilled operator fields from being published as if real.

### Modified Capabilities

<!-- None: sitemap listing, internal linking and page metadata already satisfy existing seo-discovery requirements unchanged. -->

## Impact

- `src/app/[lang]/{terms,privacy,refund,imprint}/page.tsx` — four new literal pages (copy from `src/messages/en.json` namespaces).
- `src/lib/sections.ts` — four new reserved segments so the `[section]` validator never swallows them.
- `src/app/[lang]/layout.tsx` — footer gains the four links.
- `src/lib/seo/sitemap-xml.ts` — static-page list gains the four addresses (unit test pins updated).
- `src/messages/en.json` — `terms`, `privacy`, `refund`, `imprint` namespaces + footer labels.
- Tests: sitemap unit pins, `e2e/pages.spec.ts` coverage, workers indexable-page sweep.
- Owner follow-ups recorded in the runbook: fill the imprint placeholders and review the legal copy before the Paddle live application (C14). The copy is a careful plain-language draft, not legal advice.
