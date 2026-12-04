## Why

Paddle's live-account review reads the seller's website, and Fabaluna shows no price anywhere: the refund policy and terms talk about a subscription that no visitor can see described or priced. The owner wants to apply for the Paddle live account now (2026-12-04) so approval latency is spent while gate G1 measures, and visible pricing removes a likely review blocker. This is the offer/price part of the Stage 0 change C03 `add-validation-landing` that was never built (its pre-order and listening-test parts were dropped by owner decision on 2026-12-04). It sells nothing, so it does not build ahead of the G1 gate.

## What Changes

- A new public **pricing page** at `/{lang}/pricing` (German address `/de/preise`), statically rendered and indexable. It shows:
  - the two plans: yearly €24 ("€2 a month, billed yearly"), shown first as the default, and monthly €2.99, both VAT included;
  - what stays free and what the subscription unlocks, in the access-model's terms: reading is free, tale audio is free, each book's opening chapter is free, and the rest of the book audio needs a subscription that covers every language;
  - that Paddle is the merchant of record, with links to the refund policy (14-day money-back guarantee) and the terms;
  - the "Narrated by AI voices" disclosure;
  - while checkout does not exist, an honest "subscriptions open soon" status with no purchase action. The page's call to action is to start listening for free.
- The page joins the shared static-page set, so the footer links it, it is listed in the per-language sitemap and `llms.txt`, and it gets canonical, hreflang and social metadata like the other literal pages.
- Displayed prices are owner-maintained copy in the message files and must match the Paddle catalog prices. `add-subscription-checkout` later adds the purchase action that replaces the "opening soon" status. Its own `/{lang}/subscribe` page stays the signed-in checkout surface; the pricing page links to it once checkout exists.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `billing`: **ADDED** "Public pricing page". Plans and prices are visible to every visitor before purchase; the page states the free tier, the merchant of record and the refund route; the displayed prices match what checkout charges; and no purchase action is shown while checkout is unavailable. The `access-model` spec deliberately keeps prices out of its scope, so the requirement belongs in `billing`.

## Impact

- Code: `src/app/[lang]/(site)/pricing/page.tsx`; `src/lib/pages.ts` (`pricing` added to `STATIC_PAGES` with the segments `pricing` / `preise`; the existing rewrite and redirect machinery covers the German address); `SiteFooter` link; sitemap and `llms.txt` entries; a `pricing` namespace in `src/messages/en.json` and `de.json`. There is no database change, no new endpoint, no third-party script and no CSP change.
- Depends on the `pagePath` / `PAGE_SEGMENTS` machinery from `fix-site-review-findings`, which is already on `main`.
- Owner: approve the English copy; Sandmann reviews the German copy; confirm the prices match the Paddle products before the Paddle application is submitted.
- Interaction: `add-subscription-checkout` (C14) gains one small follow-up: swap the "opening soon" status for a link to `/{lang}/subscribe` when checkout goes live. It is recorded as a note in that change.
