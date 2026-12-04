## Context

- **Why now:** the owner is applying for the Paddle live account on 2026-12-04, during G1's four-week measurement. Paddle's domain review reads the website, and fabaluna.com describes a subscription in its terms and refund policy without showing a price anywhere.
- **What exists:** the literal static pages (about, editorial policy, terms, privacy, refund, imprint) share one pattern:
  - a page under `src/app/[lang]/(site)/<page>/page.tsx`;
  - `generateStaticParams() → []` with `dynamicParams = true`, so each language renders on demand and is then cached (ISR);
  - copy in the `src/messages/{en,de}.json` namespaces;
  - metadata built with `socialMetadata` plus `pagePath` / `pageLanguagePaths`.

  `src/lib/pages.ts` (`STATIC_PAGES`, `PAGE_SEGMENTS`) is the single list that drives localized addresses (German rewrite plus permanent redirect from the English-named address), footer links, sitemap entries, hreflang and `llms.txt`.
- **Fixed decisions:**
  - Prices: decision A, yearly first, €24/year and €2.99/month, VAT included.
  - Merchant of record: decision B, Paddle.
  - The access model: reading is free, tale audio is free, each book's opening chapters (one by default) are free, and one subscription covers all paid audio in every language.
- **Not yet decided:** fixed USD/GBP prices (discussed with the owner, not decided) and Paddle's tax category. Neither blocks this page.
- **Constraints:**
  - No nonces in the CSP on public pages; the page must stay ISR-cacheable.
  - A statically rendered `[lang]` route must not read `searchParams`.
  - The AI-narration disclosure is mandatory.
  - The visual language follows `DESIGN.md`.

## Goals / Non-Goals

**Goals:**

- One honest, indexable page that a parent, Paddle's reviewer and a search engine can all read: the plans, what's free, what's paid, who processes payment, and how refunds work.
- No new machinery: the page joins the existing static-page set and inherits its routing, footer, sitemap, hreflang and metadata behaviour.
- A clean handover to `add-subscription-checkout`, which later replaces the "opening soon" status with a purchase action.

**Non-Goals:**

- No checkout, no pre-order and no waitlist form. Nothing is sold or collected. The C03 pre-order was dropped by the owner's decision of 2026-12-04.
- No per-visitor currency. The page shows EUR, and Paddle's checkout presents local currency later. Currency localization is a C14 design point if the owner adds USD/GBP prices.
- No `Product`/`Offer` structured data. Marking up a price that cannot be bought yet would mislead rich results. C14 can add it once checkout is live.
- No changes to `LockedPanel` or the locked-episode offer (C15).

## Decisions

### 1. Address: `/{lang}/pricing`, German `/de/preise`, separate from C14's `/{lang}/subscribe`

The pricing page is public, static and indexable. C14's subscribe page is `force-dynamic`, depends on the session and reads the `?return=1` parameter. Combining them would force the public page dynamic (no ISR) or the checkout page static (impossible). Keeping two pages fits the existing rule (static `[lang]` pages never read `searchParams`). Once checkout exists, the pricing page's call to action links to `/{lang}/subscribe`.

_Alternative considered:_ build `/subscribe` now as a static "coming soon" page and turn it dynamic in C14. Rejected: it changes the page's rendering mode and indexability later, and "subscribe" is the wrong word for a page whose job right now is to inform.

### 2. Prices are message copy, checked against Paddle by a release step

The prices live in the `pricing` namespace (`plans.yearly.price` and so on), just as C14's design keeps display strings in messages while checkout uses Paddle's own price objects. Reading prices from Paddle's API at render time was rejected: it adds a runtime dependency and a secret to a public static page, before live products even exist. The spec's "prices match the checkout" requirement is met procedurally:

- the owner confirms the copy against the Paddle products before submitting the application;
- C14's sweep checks both plans' amounts on the hosted checkout page against this page's copy;
- a unit test pins the English copy to the decided €24 / €2.99, so an accidental edit fails CI.

### 3. "Opening soon" state comes from build-time config, not a runtime check

A single constant in the page module, `CHECKOUT_AVAILABLE = false`, decides whether the page shows the "subscriptions open soon" notice with the free-listening call to action, or the subscribe link. C14 flips it (or replaces it with its plan-catalog config) in the same change that ships the checkout endpoint, so the page never offers an action that would fail. A runtime environment flag was considered and rejected: the page is ISR-cached, so a runtime flag would mean revalidating on flip. The deploy that ships checkout rebuilds the page anyway.

### 4. Page shape

Server-rendered, no client JavaScript beyond the site shell. The sections, in order:

1. Heading and a one-line promise.
2. Two plan cards: yearly first and marked as the best value ("€2 a month, billed yearly"), monthly second. Each shows the price, the billing period and "VAT included".
3. The status notice ("Subscriptions open soon") and the primary call to action, "Start listening free", which links to the language home.
4. "What's free / what the subscription adds": a short two-column list in the access-model's terms.
5. Payment and refunds: Paddle as merchant of record, the 14-day money-back guarantee, and links to the refund policy and the terms.
6. The AI-narration disclosure line. The footer carries it as well, and the page also states it next to the offer.

Layout and type follow `DESIGN.md` tokens; no new components beyond the plan card.

### 5. German copy

The `de` namespace is written in the same pass and goes to Sandmann for review, the same path as the German legal pages. The German address `/de/preise` comes from `PAGE_SEGMENTS`.

### 6. Verification

- **Unit:** `pages.test.ts` (segments, rewrites, redirects for `pricing`/`preise`), the sitemap and `llms.txt` tests including the new page, and the price-copy pin.
- **E2E:** extend `e2e/pages.spec.ts`. In both languages the page renders with both plans (yearly first), shows no purchase action, the free call to action is present, refund and terms links resolve, the footer links the page, and the canonical and hreflang are correct. `/de/pricing` redirects to `/de/preise`.
- `pnpm check` green; bundle budget roughly unchanged.

## Risks / Trade-offs

- [Displayed prices drift from Paddle's] → the owner confirms them at application time, C14's sweep checks them, and the unit pin catches accidental copy edits. The page states "VAT included" because the Paddle prices are set tax-inclusive (owner instruction to carry into Paddle setup).
- [Visitors from the US and UK see euro prices] → acceptable while nothing is for sale. If the owner adds fixed USD/GBP prices, C14 decides how the page shows them (it would then need per-country display, which conflicts with ISR, likely via a client-side island or Paddle's pricing preview).
- [Paddle's reviewer wants something more] → the page has the standard elements (product description, prices, merchant of record, refund policy, terms). Anything further Paddle asks for is copy-only.
- [Showing prices before selling looks like a dead end] → the free call to action keeps the page useful, and the "opening soon" wording is honest.

## Migration Plan

Additive. Ship through the normal pipeline (CI staging, then the laptop `pnpm deploy:prod`, since only that build keeps `ALLOW_INDEXING=true`). Rollback is a revert: removing the page from `STATIC_PAGES` removes its footer link, sitemap entry and route together.

## Open Questions

- Fixed USD/GBP prices: the owner's decision, which affects C14's display and not this page.
- Whether Paddle grants the eBooks tax category. This doesn't change the VAT-inclusive display, only the net revenue.
