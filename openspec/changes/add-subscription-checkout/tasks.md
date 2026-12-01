> Implementation is gated on the owner's word after G1 passes AND Paddle live approval exists (early-draft authorization 2026-11-29). Groups 1–4 are sandbox-safe groundwork; group 5 runs against the Paddle sandbox on staging; group 6 is the owner-gated live cutover.

## 1. Plan catalog and checkout

- [ ] 1.1 `src/lib/billing/plans.ts`: catalog of `yearly` (default) + `monthly`, price ids from `PADDLE_PRICE_ID_YEARLY`/`PADDLE_PRICE_ID_MONTHLY` (per-env vars, top level + staging + production in `wrangler.jsonc`); fail-closed resolution with a named missing-config reason; unit tests
- [ ] 1.2 `src/lib/billing/paddle-api.ts`: injectable-fetch client over `PADDLE_API_KEY` (secret per env) + `PADDLE_API_BASE` var, Bearer auth, loud config failure; `createTransaction` (items + `custom_data: { userId }`, collection_mode automatic, checkout.url extracted) and `createPortalSession` (customer + subscription ids, deep-link extraction); unit tests over fake fetch
- [ ] 1.3 `POST /api/billing/checkout`: session-gated 401, zod `{ plan }` (unknown → 400, the tampered-request scenario), unconfigured price → 503 named reason, rate-limit binding via the route-guard pattern; returns `{ checkoutUrl }`; unit + workers pins (signed-out, tampered, unconfigured, happy path shape)
- [ ] 1.4 `/{lang}/subscribe` page: force-dynamic, yearly first, sign-in CTA when signed out, start-checkout buttons → POST → redirect, `?return=1` honest "confirmation pending" state (no error, no unlocked player), canonical/OG metadata over the SEO helpers, `subscribe` message namespace (en); e2e: plans render signed out, sign-in CTA, return state, anonymous checkout POST 401

## 2. Webhook lifecycle completion

- [ ] 2.1 Migration `drizzle/0008_*.sql` (logical 0009, additive): `subscriptions.provider_customer_id` + `billing_dead_letters(id, provider, received_at, payload, reason)`; schema table + applied local + staging
- [ ] 2.2 Parser: extract `data.customer_id` from `subscription.*` events (null update keeps the existing value); map `adjustment.*` into `BillingEvent.refund` `{ subscriptionProviderId, full, approved }` (action=refund, type=full, status=approved; everything else recorded only); unit tests per event shape incl. pending partial and chargeback non-action
- [ ] 2.3 `processBillingEvent`: refund branch updates the target row (`status: canceled`, period kept) behind the same `last_event_at < occurred_at` guard; store `providerCustomerId`; unit + workers pins (refund applied once, duplicate no-op, older event skipped)
- [ ] 2.4 Dead-letter: the webhook route records schema-rejected signed payloads in `billing_dead_letters` (provider, payload, reason) and still answers 200; workers pin
- [ ] 2.5 Entitlement review task (the one `src/lib/entitlement.ts` demands): check `GRACE_PERIOD_MS` and the null-period fail-safe against real Paddle dunning/retry behaviour; write the conclusion onto `isEntitled` (expect: keep both)

## 3. Portal and account surface

- [ ] 3.1 `POST /api/billing/portal`: session-gated, resolve `provider_customer_id` + `provider_sub_id` server-side from the user's newest subscription row (409 named reason when missing), mint the portal session, return overview + cancel + update-payment deep links (never stored/cached); unit + workers pins (signed-out, no row, no customer id, happy path)
- [ ] 3.2 Account page subscription section: status from the newest row (active with paid-through date, ending on the scheduled `cancel_at` when set, none → start CTA to the subscribe page), Start and Manage actions wired to the two endpoints, localized strings; e2e: section states signed in with no subscription, endpoints 401 anonymous
- [ ] 3.3 Shared query helper `src/db/queries/billing.ts` for the user's newest subscription row (full row) — the stream route's inline pick stays as is

## 4. Local verification

- [ ] 4.1 `pnpm check` green; unit + workers suites green; desktop e2e + device matrix green; bundle budget re-checked (expect ~flat: no Paddle.js); `pnpm cf-typegen` refreshed for the new vars
- [ ] 4.2 New coverage passes: catalog fail-closed, checkout endpoints, parser extensions, refund branch, dead-letter, portal endpoint, subscribe + account surfaces

## 5. Staging sandbox sweep (owner-assisted, sandbox only)

- [ ] 5.1 CI staging deploy green (migration + vars + endpoints live; sandbox `PADDLE_API_KEY` + sandbox price ids configured as staging secrets/vars)
- [ ] 5.2 Real sandbox purchase end to end: hosted page (test card) → `subscription.created` webhook links the user via `custom_data` → paid chapter plays (entitlement live) → account shows active → portal cancel → scheduled `cancel_at` visible → entitlement rules verified at period end
- [ ] 5.3 API-driven simulations (the spike recipe): pause (locked), dunning `past_due` (still entitled), full refund `adjustment.updated` approved (entitlement ends, event recorded); a schema-rejected signed payload lands in `billing_dead_letters`
- [ ] 5.4 §13 forced-retry observation: force one failed delivery, confirm Paddle's redelivery de-duplicates (idempotency under retry) and record the tolerance finding against the spike's open item

## 6. Live cutover (OWNER-GATED: G1 passed + Paddle live approval)

- [ ] 6.1 OWNER: Paddle live account approved and set up — live products/prices (€24/yr, €2.99/mo), checkout completion redirect to `/en/subscribe?return=1` on the hosted page/default payment link, webhook destination on the custom domain (staging keeps its sandbox destination), live `PADDLE_API_KEY`, live price ids as production vars
- [ ] 6.2 Production deploy (migration + vars live; production fail-closed verified before keys, then open after); production sweep: real purchase + refund cycle, webhook destination on the custom domain, entitlement live, account management working
- [ ] 6.3 `workers_dev` retirement decision: both webhook destinations AND Google callbacks off workers.dev → set `workers_dev: false` (the C13 handoff); runbook billing section (architecture, sandbox/live posture, the G2 read: checkout starts from logs vs paywall views from Web Analytics)
- [ ] 6.4 Close out: `openspec validate --strict`, tasks checked, AGENTS.md current state updated (billing 9 → 11 requirements, capability COMPLETE), AGENTS.md unblocked-status note removed
