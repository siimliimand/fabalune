## Context

- **What exists (Stage 0 spike, proven on the sandbox)**: the provider-neutral contract `src/lib/billing/types.ts` (`BillingProvider` with `verifyWebhook` + `parseEvent` only — plan §7.6's `createCheckout`/`customerPortalUrl` were never added, deliberately: the spike sold nothing); the Paddle adapter with Web Crypto HMAC verification (constant-time, multi-`h1`, 5 s tolerance), zod parsing (loose for Paddle-owned fields, strict for our `custom_data`), and the 1:1 status map (`active|trialing|past_due|paused|canceled`); `processBillingEvent` with insert-once de-duplication and the in-write `last_event_at` ordering guard; the route `POST /api/webhooks/[provider]` (404 unknown / 401 bad signature / 200 otherwise, 200 `rejected` for signed-but-invalid payloads — with a comment inviting this change to add a dead-letter record); `subscriptions` + `webhook_events` tables (no customer id column); `src/lib/entitlement.ts` (`isFreeChapter`, `isEntitled` with `GRACE_PERIOD_MS` 24 h and the null-period fail-safe — both explicitly left "for add-subscription-checkout to revisit"); the stream endpoint already reads the user's newest subscription row. Sandbox evidence: notification destination + 4 simulator runs (created/renewed/canceled/past_due) stored 6 signed events with newest-state-wins; simulator events carry no `custom_data`, so rows land `user_id NULL` — entitles nobody.
- **What's missing**: everything that sells. No plan catalog, no checkout, no portal, no customer id storage, no refund handling (Paddle refunds arrive as `adjustment.*`, which the parser records as no-op subscription-less events), no account/subscribe surfaces, and the account page has no subscription section.
- **Decisions A and B are fixed**: yearly-first €24/year + €2.99/month (A); Paddle as merchant of record (B, provider-neutral interface kept). §13's open item "timestamp tolerance / forced-retry observation" is folded into this change.
- **Paddle mechanics (checked 2026-11-29, developer.paddle.com)**: no API-hosted checkout — the server creates a transaction (`POST /transactions`, `items: [{ price_id }]`, `custom_data`, `collection_mode: automatic`) and the response's `checkout.url` (default payment link + `?_ptxn=<txn id>`) is the checkout handoff; the completion redirect is configured on Paddle's side. Portal sessions: `POST /customers/{customer_id}/portal-sessions` with `subscription_ids` returns temporary authenticated deep links — `cancel_subscription`, `update_subscription_payment_method`, overview — that must not be cached or stored. Adjustments: `adjustment.created/updated` carry `action` (refund/chargeback/credit), `type` (full/partial), `status` (pending_approval → approved → reversed/declined), `transaction_id`, and `subscription_id` set automatically.
- **Scale**: two plans, one currency display, Stage 2 is English-only (German is C18); checkout volume at launch is small; D1 batch writes; the established patterns to reuse are session-gated endpoints (C12's email-preferences), injectable-fetch API clients (the Resend sender), fail-closed missing-config with named errors (the pipeline publish gates), and per-environment vars declared top level + both environments (the C13 binding lesson).

## Goals / Non-Goals

**Goals:**

- The `billing` capability complete: a visitor can subscribe, a subscriber can manage (cancel, payment method) without support, and every lifecycle event — created, renewed, canceled, paused, payment failed, refunded — lands correctly in the subscription row that drives entitlement.
- The buyer's path entirely on Paddle's hosted page; our bundle and CSP unchanged (no Paddle.js).
- The account area tells the truth: current status, the end date already scheduled by a cancellation, and a real manage action.

**Non-Goals:**

- No locked-episode CTA, stream hardening, MP3 downloads, or offline episodes (C15 owns those and completes `access-model`); `LockedPanel` is untouched.
- No account-page polish or listening statistics (C16).
- No funnel analytics build-out: G2's "checkout starts per paywall view" is read later from server logs (checkout POSTs) and Cloudflare Web Analytics (episode/subscribe page views) — recorded as an ops note, not a feature.
- No German pricing experiments (the €3.99 DE/Nordics test is §4 territory, later stages).
- No Paddle.js inline/overlay checkout; the hosted-page redirect is the whole UI.

## Decisions

### 1. Scope split follows the §9.2 map, not the §10 row's full width

C14 completes `billing` (9 baseline requirements + 2 ADDED). The locked-episode subscription offer — access-model's "Locked episode presentation" scenario with the offer — completes at C15. So the purchase entry points in C14 are the account area and the `/{lang}/subscribe` page; C15 wires `LockedPanel`'s CTA to the subscribe page. In the window between C14 and C15 landing, the paywall is purchasable but not advertised from locked episodes — an acceptable interim for a staged Stage 2 (C15 follows at once, 4 days).

### 2. Plan catalog: server config, yearly first, fail-closed

`src/lib/billing/plans.ts` defines the catalog: `yearly` (default, presented first) and `monthly`, each carrying its Paddle price id read from per-environment vars (`PADDLE_PRICE_ID_YEARLY`, `PADDLE_PRICE_ID_MONTHLY` — sandbox ids in staging, live ids in production, so staging keeps selling nothing real). Display strings (prices, billing period) are localized copy in the messages, maintained by the owner — the checkout page itself shows Paddle's authoritative amounts, and the server-decided-price guarantee lives in the price id, which the client never sees or chooses. A checkout request for a plan key whose price id is not configured is refused 503 with a named reason (the pipeline-gate pattern): the change stays deployable to any environment without billing config and cannot half-sell.

### 3. Checkout: server-created transaction, redirect to Paddle's hosted page, no Paddle.js

`POST /api/billing/checkout`, body `{ plan }` (zod enum — anything else 400, the "Tampered request" scenario), session-gated 401 when signed out (the email-preferences pattern). Handler: catalog lookup → Paddle API `POST /transactions` with `items: [{ quantity: 1, price_id }]`, `custom_data: { userId }` (the exact shape the parser already reads strictly), `collection_mode: "automatic"` → return `{ checkoutUrl }` from the response's `checkout.url`; the client redirects. Why no Paddle.js overlay: the redirect keeps every third-party script off our pages (CSP and bundle posture unchanged — the Web Analytics beacon stays the only conditional third-party tag), works for signed-in redirect flows without client-side state, and the completion redirect is configured on Paddle's side anyway. The Paddle API client (`src/lib/billing/paddle-api.ts`) is the Resend discipline: injectable fetch, Bearer auth over `PADDLE_API_KEY` (secret per environment), base URL var (`PADDLE_API_BASE`, sandbox vs live), loud config failure, small response parsing (only what we use: `checkout.url`, `customer_id`, error messages). POSTs to `/api/billing/*` reuse the C11 rate-limit binding via the route-guard pattern (shared budget with auth POSTs is fine at MVP scale; skipped in development).

### 4. Return handling: honest pending, entitlement strictly webhook-driven

The completion redirect (configured in Paddle's dashboard against the default payment link / hosted-checkout link — an owner cutover step) lands on `/{lang}/subscribe?return=1`. The page is `force-dynamic` (it shows per-user state AND reads a search param — the C11 ISR lesson). With `return=1` and no active subscription row yet, it renders "confirming your subscription — this can take a few moments" with a re-check action, never an error, never an unlocked player (the "Return before confirmation" scenario). There is no client-trusted entitlement anywhere: pages and the stream endpoint keep reading only the webhook-written row.

### 5. Refunds: act only on full + approved, under the same ordering guard

The parser maps `adjustment.*` into `BillingEvent` with a new optional `refund` payload (`{ subscriptionProviderId, full, approved }`), derived from `action === "refund"`, `type === "full"`, `status === "approved"`. `processBillingEvent` grows a branch: a full approved refund updates the target subscription row (`status: "canceled"`, period kept for the record) behind the SAME `last_event_at < occurred_at` guard the upsert uses — so if a later provider event already spoke, the refund does not resurrect older state, and the provider's own subsequent `subscription.*` event remains authoritative. Everything else (partial refunds, pending approvals, declines, chargebacks, credits) is recorded in `webhook_events` only — the spec's only refund scenario is the full refund, and Paddle's own subscription events carry any chargeback-driven state change. The adjustment event's id lands in `webhook_events` like any event, so redeliveries de-duplicate.

### 6. Customer identity: one additive column, extracted from every subscription event

Migration `drizzle/0008_*.sql` (logical 0009, additive): `ALTER TABLE subscriptions ADD COLUMN provider_customer_id text` + `CREATE TABLE billing_dead_letters (id, provider, received_at, payload, reason)`. The parser extracts `data.customer_id` from every `subscription.*` event into the new column (present on essentially every real event; null keeps the row's existing value on update, so an early event without it cannot erase a later one). The portal endpoint resolves `provider_customer_id` + `provider_sub_id` from the user's newest subscription row **server-side** — no client-supplied identifiers influence whose portal is minted (the portal-link security model: auth first, ids from the session's own row). A user whose row lacks a customer id gets a named 409, not a broken portal link.

### 7. Portal sessions: minted per click, deep links for the two self-service actions

`POST /api/billing/portal` (session-gated, rate-limited) calls `POST /customers/{customer_id}/portal-sessions` with `subscription_ids: [providerSubId]` and returns the three deep links: overview (Manage), `cancel_subscription` (Cancel — the cancellation form pre-opened; the resulting `scheduled_change` flows back through the webhook into `cancel_at`, which the account section displays as the paid-through date), and `update_subscription_payment_method`. Links are temporary Paddle tokens: returned to the client, never stored, never cached; a fresh session every click. This is baseline "Self-service management" — cancel and payment method from the account area without support.

### 8. Entitlement review: keep the grace period, keep the fail-safe, write the review down

Paddle keeps a subscription in `past_due` through dunning retries (baseline: entitled while the provider retries), so `GRACE_PERIOD_MS` only guards a lost or late `canceled` webhook. Paddle retries failed webhook deliveries automatically, and the route answers 2xx to everything signed, so a lost delivery is a rare, operator-visible (dashboard shows failed destinations) case; 24 h of continued access on a missed cancellation is the right customer-friendly failure and stays. The null-period fail-safe also stays: events without `current_billing_period` are rare and unlinked-like in spirit — access is granted only when bounded. The review (a demanded task) records this reasoning on `isEntitled` and adjusts nothing.

### 9. Verification and the sandbox-before-live sequence

- **Unit**: catalog resolution and fail-closed refusal; checkout request building (items, `custom_data`, no client-settable amount) and response extraction; parser extensions (`customer_id` extraction, adjustment mapping, partial/pending non-action); refund branch under the ordering guard; dead-letter framing; portal request/response shapes.
- **Workers**: the webhook route with `adjustment.created/updated` deliveries (accepted, recorded, refund applied exactly once, duplicates no-op); tampered plan 400; signed-out 401; portal endpoint with/without a subscription row; dead-letter written on a signed-but-invalid payload.
- **E2E**: subscribe page (yearly first, sign-in CTA signed out, canonical metadata, `return=1` pending state), anonymous checkout/portal POST refusals, account section with no subscription. Checkout completion needs Paddle: staging sweep, not e2e.
- **Staging sweep (sandbox)**: a real sandbox purchase through the hosted page with a test card → `subscription.created` webhook with `custom_data.userId` → entitlement live on a paid chapter (stream 200 path) → account shows active → portal cancel → `canceled`/`cancel_at` webhook → entitlement ends at period end per the rules → API-driven simulations for pause, dunning (`past_due` stays entitled) and a full refund (entitlement ends) — the spike's simulator recipe. The §13 forced-retry observation runs here (force a 4xx once, confirm redelivery and de-duplication).
- **Live cutover (owner-gated)**: after G1 + Paddle live approval — live products/prices, API key, destination on the custom domain, completion redirect, price ID vars; then the production sweep (small real purchase, refund it) and the `workers_dev` retirement decision (both webhook destinations + Google callbacks off workers.dev by then).

### 10. Rollback

The whole feature is inert without config: no price ids → checkout 503s; no API key → the client fails loud at call time; the subscribe page still renders (plans + sign-in), the account section shows "no subscription". Webhooks keep working exactly as the spike proved them (the route contract is untouched); the refund branch and dead-letter only add behaviour on new event types. The migration is additive; `wrangler rollback` plus re-deploying the previous build returns the pre-C14 posture.

## Risks / Trade-offs

- [Implementation begins before G1's verdict exists] → the owner authorized early drafting, not early selling: implementation starts on their word after G1 passes, and nothing real can be sold before the live cutover (sandbox-only until then, fail-closed without live price ids).
- [Paddle live approval timing is outside our control] → the cutover is the last task group and fully owner-gated; staging progresses against the sandbox the whole time, so approval latency costs nothing in code readiness.
- [The hosted-page redirect is a coarser UX than an inline overlay] → deliberate (no third-party script, no CSP/bundle cost); the completion redirect is a Paddle-side config; if launch feedback demands inline checkout, Paddle.js is an additive later change, not a rework.
- [Display copy and Paddle prices can drift] → display strings are owner-maintained copy; the checkout shows Paddle's authoritative amounts; the sweep asserts both plans' amounts on the hosted page.
- [Refund semantics beyond the spec's one scenario] → only full approved refunds end entitlement; partial refunds and chargebacks ride Paddle's own subscription events and the event record; a dispute investigation reads `webhook_events`.
- [Portal links leak if cached or logged] → temporary tokens: never stored, never cached, minted per click, returned only to the authenticated requester.
- [`custom_data` linking fails silently on some flow (e.g. checkout created outside our endpoint)] → rows land `user_id NULL` and entitle nobody, exactly as the spike proved; the sweep asserts a real purchase links, and the account area is the only purchase surface.

## Migration Plan

1. Local: migration 0008 applied; `pnpm check`, unit + workers + e2e green.
2. CI staging deploy (migration + vars + endpoints live, sandbox price ids configured); the sandbox sweep runs the full purchase → cancel → refund → dunning cycle.
3. Wait for G1 + Paddle live approval (owner).
4. Owner cutover: live provisioning, production deploy, production sweep, `workers_dev` retirement decision.
5. Rollback per decision 10.

## Open Questions

None blocking. The hosted-checkout-vs-default-payment-link choice (both are Paddle-hosted pages reached via the transaction's `checkout.url`) is an owner cutover detail — the code consumes whatever `checkout.url` the transaction returns, and the cutover checklist walks the dashboard steps either way.

## Handoff from `add-pricing-page`

The public pricing page (`/{lang}/pricing`, German `/de/preise`) ships before this change. When checkout goes live, this change SHALL: flip `CHECKOUT_AVAILABLE` in `src/app/[lang]/(site)/pricing/page.tsx` and point the page's call to action at `/{lang}/subscribe`; check the hosted-checkout amounts against the pricing copy (`pricing.*.price` in the message files, pinned by `tests/unit/pricing-copy.test.ts`); and own any currency display if USD/GBP prices are added (the page is static, so per-country prices need a client island or a Paddle pricing preview). The page deliberately carries no `Product`/`Offer` structured data until something can be bought.
