## Why

Nothing can be built or measured until the stack is proven and the repository has a toolchain. Gate G0 of the site plan requires a technical spike (`docs/new-site-plan.md` §6.5) showing that Next.js on Cloudflare Workers can do the four things the product depends on: cached pages that update when content is published, passwordless sign-in, subscription state driven by payment webhooks, and paid audio that plays on a locked iPhone. Building that spike as a deployed walking skeleton, rather than throwaway code, gives every later change a foundation to extend.

## What Changes

- Scaffold the repository: Next.js 16 (App Router) with `@opennextjs/cloudflare`, TypeScript, Biome, Vitest, Playwright, Drizzle, and a `pnpm check` command.
- Create Cloudflare resources for two isolated environments (staging, production): Worker, application database (EU jurisdiction), tag-cache database, and cache, public and private buckets.
- Add a first database migration: auth tables, a minimal content model, `subscriptions`, `webhook_events`.
- Add one public story page that is generated on first request from the database, cached, and refreshed by a token-protected revalidation endpoint.
- Add sign-in by emailed link and by Google, restricted to an allowlist of addresses until bot protection exists.
- Add a payment webhook endpoint behind a provider-neutral interface, with a Paddle sandbox adapter: signature verification, idempotency, out-of-order protection, subscription row updates.
- Add the entitlement function and the paid-audio stream endpoint with byte-range support, plus a private test page for device testing.
- Add baseline security headers and a block on search-engine indexing that stays on until launch.
- Add a health endpoint, a bundle-size budget, and continuous integration.
- Record the spike results, including a real-device checklist, in `docs/spikes/stage-0-technical-spike.md`.

Not included: visual design, the real player, real content, production checkout and plans, Turnstile and rate limiting, the content pipeline. Each has its own change in `docs/implementation-plan.md` §10.

## Capabilities

### New Capabilities

- `platform-foundation`: how the application is built, deployed and operated: the Workers runtime, isolated environments, on-request page generation with on-demand revalidation, versioned migrations, the bundle budget, automated checks, the health endpoint, and the pre-launch restrictions on indexing and sign-in.

### Modified Capabilities

None. This change implements the first part of four baseline capabilities without altering their requirements:

- `accounts`: passwordless sign-in, single-use expiring links, revocable sessions.
- `billing`: authentic webhooks, idempotent processing, out-of-order events, entitlement from subscription state, event record.
- `audio-delivery`: entitlement-checked delivery, private storage, byte-range requests, private caching.
- `privacy-security`: security headers, secret handling, personal data location.

## Impact

- **Code:** new application under `src/`, configuration files at the repository root, `drizzle/` migrations, `tests/`, `e2e/`, `scripts/`, CI workflow.
- **Infrastructure:** new Cloudflare resources (names in `docs/implementation-plan.md` §5). Requires the Workers Paid plan. The application database must be created with EU jurisdiction, which cannot be changed later.
- **External accounts needed from the owner:** Cloudflare, Resend, a Google OAuth client, a Paddle sandbox account, a GitHub repository.
- **Dependencies:** `next`, `react`, `@opennextjs/cloudflare`, `wrangler`, `drizzle-orm`, `drizzle-kit`, `better-auth`, `@better-auth/drizzle-adapter`, `resend`, `zod`, `tailwindcss`, `@biomejs/biome`, `vitest`, `@cloudflare/vitest-pool-workers`, `@playwright/test`.
- **Decisions that stay open:** the payment provider (site plan §1.2, proposal B) is not decided by the sandbox adapter; pricing (proposal A) is untouched because no plan or price is created.
- **Cost:** Workers Paid at $5 per month; no other recurring cost.
