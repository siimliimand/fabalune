## Context

The 2026-12-01 whole-codebase audit flagged legal pages as owed with no owning change: C03 (`add-validation-landing`) bundled them with a landing page + listening-test pages whose validation work the owner has not run. Meanwhile production already collects personal data (account emails, favorites, progress, digest opt-ins — C11/C12 are archived) and the Paddle live application (C14) requires these pages. The site is a Next.js App Router tree on `@opennextjs/cloudflare`; public literal pages (`/about`, `/editorial-policy`) already exist with an established pattern: a static segment folder under `[lang]`, copy in a message namespace, `RESERVED_PAGE_SEGMENTS` guarding the `[section]` validator, footer links, sitemap listing.

Owner decisions recorded 2026-12-01: operator identity = **placeholders for now**; contact email = **hello@fabaluna.com**; governing law = **Estonian**; refund stance = **14-day money-back on a first purchase** + statutory EU withdrawal right, with Paddle staying Merchant of Record.

## Goals / Non-Goals

- Goals: four live, indexable, canonically-addressed legal pages in English; one shared operator block; footer reachability from every page; sitemap inclusion; placeholder fields visibly marked; tests pinning all of it.
- Non-Goals: German translations (C18 owns the localized imprint); lawyer-reviewed final copy (this is a careful plain-language draft — owner review before the Paddle application is a runbook step); the C03 landing page and listening-test pages (stay owed separately); any change to data practices (the privacy _policy_ only restates the existing `privacy-security` engineering rules); cookie-banner/consent tooling (the site runs no trackers — nothing to consent to).

## Decisions

1. **Four literal page folders, not a parameterized `/[legal]` route.** Matches `about`/`editorial-policy` exactly: static wins over `[section]`, per-page `generateMetadata`, zero new routing machinery. Alternative (one dynamic `[doc]` route) was rejected — it would need its own validator and would diverge from the established pattern for four static pages.
2. **Copy lives in `src/messages/en.json` namespaces (`terms`, `privacy`, `refund`, `imprint`), structured as sections.** Consistent with the existing pages; each namespace holds a `title`, intro `paragraphs`, and `sections: [{ heading, paragraphs[] }]` so pages render uniformly and future translations add a locale file rather than touching components. Alternative (hardcoded TSX per page) rejected — it would fork the translation path next-intl already provides.
3. **One operator block, defined once in the imprint namespace and referenced by the other pages.** Terms, privacy and refund state "the operator" and link to `/imprint`; only the imprint carries the legal-name/address fields. This keeps the placeholder discipline honest: unfilled facts exist in exactly one message file, in exactly one place.
4. **Placeholders render as visible bracketed markers** (`[Owner legal name]`, `[Postal address]`, `[Registry code, if any]`) — plain text in the message file, so nothing false is ever published, and a grep for `\[Owner` finds every unfinished field. The runbook's launch checklist gains "fill the imprint + review legal copy" ahead of the Paddle application.
5. **Refund policy defers billing mechanics to Paddle** (MoR since decision B) while committing the operator to the voluntary 14-day money-back guarantee. The page says who processes payment, what the operator guarantees, what the law grants, and where to ask — without duplicating Paddle's checkout flows, which C14 will wire.
6. **All four pages are indexable and in the sitemap.** They are public, language-static content with no personal data; the crawler policy needs no new rules (no `/*/terms`-style disallows — legal pages are meant to be found). Metadata reuses `socialMetadata` with canonical paths, same as `about`.

## Risks / Trade-offs

- [Draft copy is not legal advice; a wrong clause is worse than no clause] → Plain-language scope kept narrow (state what the product does, never invent consumer rights beyond the statutory minimum + the chosen guarantee); the runbook launch checklist makes owner review a gate before indexing opens (the site is currently `noindex` dark anyway).
- [Placeholder imprint ships accidentally to production] → Visible markers make it obvious; the launch sweep (C13 5.3) will render the page — the reviewer sees the brackets; the runbook step is explicit.
- [Sitemap unit test pins ordering (`entries[length - 2]` is `about`)] → The test is updated to assert by URL lookup instead of array position, or the pin moves to the new end of list — either way the pin stays meaningful.
- [Locale files drift: `de` arrives with C17/C18 and must translate four namespaces] → The message structure is data-only; a missing locale falls back per next-intl config already in place for other namespaces.

## Migration Plan

Additive only: new folders, new namespaces, two touched shared files (`sections.ts` reserved list, `layout.tsx` footer, `sitemap-xml.ts` static list). No migrations, no secrets, no worker changes. Rollback = revert the commit; the pages disappear and the footer loses four links. Staging deploy rides the normal CI-gated pipeline; production gets the pages whenever the next launch deploy happens (before the Paddle application, per the checklist).

## Open Questions

- The exact legal identity behind the placeholders (owner decision — deliberately deferred; owner confirmed placeholders 2026-12-01).
- Whether the imprint should also publish a VAT/EORI number — only meaningful once the operator identity is real; left out of the placeholder set for now.
