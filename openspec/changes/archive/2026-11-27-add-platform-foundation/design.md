## Context

The repository contains documentation and specifications only. The site plan fixes the stack (Next.js with `@opennextjs/cloudflare` on Cloudflare Workers, D1, R2, better-auth) and asks for a technical spike before any product work (`docs/new-site-plan.md` §6.5). `docs/implementation-plan.md` gives the versions, resource names and repository layout this change follows.

Constraints:

- One developer. Every moving part added here has to be maintained by one person.
- The payment provider and the prices are undecided (site plan §1.2, proposals A and B). Nothing here may depend on either.
- fabaluna.com may not be registered yet. Everything in this change must work on a `workers.dev` address.
- Staging is reachable from the internet, and bot protection arrives in a later change (`add-free-accounts`).

## Goals / Non-Goals

**Goals:**

- A repository where `pnpm dev`, `pnpm preview`, `pnpm check` and a deploy to staging work.
- Evidence, on real devices, for each spike item of site plan §6.5: on-demand revalidation of cached pages, D1 read and write, sign-in by emailed link and by Google, a sandbox webhook updating a subscription row, a private R2 file playing on an iPhone with the screen locked including seeking, and the bundle size.
- Code that later changes extend rather than replace: the database client, the auth setup, the billing interface, the entitlement function and the stream handler.

**Non-Goals:**

- Visual design, the bedtime player, catalog pages, real stories or audio.
- Checkout, plans and prices, the customer portal, refunds.
- Turnstile and rate limiting. The sign-in allowlist stands in for them until `add-free-accounts`.
- The content pipeline, sitemaps, the podcast feed, analytics.
- A custom domain, cache purge, or performance tuning.

## Decisions

### 1. Walking skeleton, not a throwaway spike

The spike is written as the first slice of the real application and stays in the repository. Only the private test page is temporary.

_Alternative:_ a disposable prototype. Rejected because the risky parts (auth on Workers, range streaming, cache configuration) are exactly the parts that would have to be rewritten, and the proof would not transfer.

### 2. One package at the repository root

Layout as in `docs/implementation-plan.md` §4: `src/` for the application, `pipeline/` (later) for the Node-only CLI, `drizzle/` for migrations.

_Alternative:_ a pnpm workspace. Rejected for now: OpenNext needs extra configuration in monorepos, and there is one deployable.

The scaffold is generated with `create-cloudflare` (Next.js, Workers platform) in a temporary directory and copied in, because the generator needs an empty directory and this repository already holds `docs/`, `openspec/`, `AGENTS.md` and `.gitignore`.

### 3. Pinned versions, with two known compatibility checks

Versions from `docs/implementation-plan.md` §3, pinned exactly.

- **TypeScript 7.0.2** is a new major. Try it first. If Next.js 16.4, drizzle-kit or the editor tooling fail, pin the last 6.x and record it in the spike report.
- **Vitest 4.1.x**, not 5: `@cloudflare/vitest-pool-workers` 0.23.0 declares `vitest ^4.1` as its peer.

### 4. Pages are generated on first request, never at build time

`generateStaticParams` returns an empty array and dynamic parameters stay enabled, so each story page is rendered on its first request and stored in the cache.

_Why:_ `next build` runs against local bindings and cannot read the production database, and content will be published by the pipeline, not by deployments.

_Alternative:_ pre-render at build time with remote bindings. Rejected because it ties content to deployments and makes builds slow and dependent on credentials.

Consequence: a new deployment starts with a cold page cache. Acceptable; pages regenerate on first visit.

### 5. OpenNext caching: the documented small-site recipe

| Component                          | Implementation | Binding                    |
| ---------------------------------- | -------------- | -------------------------- |
| Incremental cache                  | R2             | `NEXT_INC_CACHE_R2_BUCKET` |
| Queue (time-based revalidation)    | Durable Object | `NEXT_CACHE_DO_QUEUE`      |
| Tag cache (on-demand revalidation) | D1, Next mode  | `NEXT_TAG_CACHE_D1`        |

The regional cache and automatic cache purge are left out. Purge requires a zone and an API token, and it is only needed when the regional cache is used.

_Alternative:_ on-demand revalidation only, without the queue. Rejected because the home page will need time-based revalidation, and proving both modes now costs one binding.

Page data is tagged `story:<id>` and `lang:<lang>`. The revalidation endpoint accepts tags and paths and calls `revalidateTag(tag, "max")` and `revalidatePath(path)`. The single-argument `revalidateTag` is deprecated in Next.js 16.

### 6. Two databases; the application database is created in the EU jurisdiction

- `fabaluna-db-<env>` (binding `DB`), created with `--jurisdiction=eu`. It will hold personal data, and a jurisdiction can be set only at creation.
- `fabaluna-tags-<env>` (binding `NEXT_TAG_CACHE_D1`) for OpenNext's revalidation table.

_Alternative:_ one database with both bindings. Rejected: OpenNext creates and writes its own table, and keeping it out of the application schema keeps migrations clean.

Buckets hold no personal data and are created without a jurisdiction: `fabaluna-cache`, `fabaluna-public`, `fabaluna-private`.

### 7. Environments through wrangler `env`

`wrangler.jsonc` defines `env.staging` (Worker `fabaluna-web-staging`) and `env.production` (Worker `fabaluna-web`). Bindings are declared per environment; `WORKER_SELF_REFERENCE` points at that environment's own Worker name. The top level is used for local development with emulated bindings. Deploys pass `--env=<name>` to `opennextjs-cloudflare`.

Both environments are deployed in this change, production last, so that isolation is demonstrated rather than assumed. Production stays unindexed and allowlisted.

### 8. No middleware

Next.js 16 calls it `proxy.ts`; OpenNext's support is experimental, and on-demand ISR requests bypass it. Language validation happens in the `[lang]` layout, authentication in route handlers and server components, headers in `next.config.ts`.

### 9. Authentication is constructed per request

The D1 binding exists only inside a request, so `getAuth()` builds the better-auth instance from the request's environment each time. Configuration: Drizzle adapter (`@better-auth/drizzle-adapter`, provider `sqlite`), magic-link plugin sending through Resend, Google as social provider, database sessions.

The auth tables are generated once by the Better Auth CLI from a CLI-only configuration file that needs no Workers environment; the generated Drizzle schema is committed and becomes part of migration 0001.

**Allowlist.** `AUTH_ALLOWED_EMAILS` is enforced in two places: the magic-link sender returns without sending for other addresses (and the response is identical either way), and database hooks refuse to create a user or a session for other addresses, which covers Google sign-in.

_Alternative:_ put staging behind Cloudflare Access. Rejected for this change: the deploy step populates the cache through a helper Worker on `workers.dev`, which Access would block without a service token, and the Paddle webhook would need an exception. The allowlist removes the abuse risk (sending email to arbitrary addresses) with less machinery.

Until a sending domain is verified, Resend's test sender delivers only to the account owner's address. That is sufficient for the spike.

### 10. Billing: a provider-neutral interface with a Paddle sandbox adapter

```ts
interface BillingProvider {
	readonly id: string;
	verifyWebhook(rawBody: string, headers: Headers): Promise<boolean>;
	parseEvent(rawBody: string): BillingEvent;
}

type BillingEvent = {
	eventId: string; // provider's event id, used for de-duplication
	type: string;
	occurredAt: number; // ms
	subscription?: {
		providerSubId: string;
		userId: string | null; // from the checkout's custom data
		status: "active" | "trialing" | "past_due" | "paused" | "canceled";
		plan: string | null;
		currentPeriodEnd: number | null;
		cancelAt: number | null;
	};
};
```

`createCheckout` and the customer portal are added by `add-subscription-checkout`.

Paddle is used here because its sandbox is self-serve and it is a candidate under either outcome of proposal B. Adding a Stripe adapter later means implementing the same two functions.

**Verification** uses Web Crypto, not the Paddle SDK, so that it runs in the Workers runtime without Node's `crypto` and stays a dozen lines that can be unit-tested: parse `Paddle-Signature` (`ts=…;h1=…`), compute HMAC-SHA256 over `ts + ":" + rawBody` with the destination secret, compare in constant time, reject timestamps outside the tolerance. The tolerance is configurable and starts at 5 seconds, the default of Paddle's own SDKs.

**Processing** (`processBillingEvent`), in one D1 batch:

1. Insert `(provider, event_id)` into `webhook_events`. If the row exists, return "duplicate" and change nothing.
2. If the event carries a subscription and `occurredAt` is not newer than the row's `last_event_at`, keep the event record and skip the update.
3. Otherwise upsert the subscription by `provider_sub_id`.

The route answers 200 for accepted and duplicate events, 401 for a failed signature, 404 for an unknown provider. An event whose subscription has no user id is stored unlinked and entitles nobody.

### 11. Entitlement and the stream endpoint

Two pure functions decide access everywhere:

```ts
isFreeChapter(story, chapter): boolean   // tale, or chapter.number <= story.freeChapters
isEntitled(subscription, now): boolean   // past_due, or active/trialing within period end + grace
```

`past_due` stays entitled because the provider is still retrying (baseline `billing`: failed renewals). The grace period on `active` guards against a missed cancellation event. `add-subscription-checkout` reviews both against real provider behaviour.

The handler is a function `handleStream(request, deps)` so that it can be tested in the Workers runtime without Next.js; the route file only wires it up.

```
GET|HEAD /api/stream/<assetId>
  asset not found or not ready              → 404
  chapter is free                           → 302 to the public URL
  no session                                → 401 (JSON)
  not entitled                              → 403 (JSON)
  Range header unsatisfiable                → 416 with Content-Range: bytes */<size>
  Range header valid                        → 206, Content-Range, Content-Length
  no Range header                           → 200, Content-Length
  always: Accept-Ranges: bytes, Content-Type: audio/mpeg, ETag,
          Cache-Control: private, max-age=3600
```

The file size comes from `audio_assets.bytes`, so each request makes one R2 call (`get` with `{ range: { offset, length } }`). The body is returned as a stream. Single ranges and suffix ranges are supported; a multi-range request is answered with the whole file, which the HTTP specification permits.

The endpoint is same-origin on purpose: the `<audio>` element sends the session cookie without any token in the URL.

### 12. Migration 0001: a subset of the target schema

```
user, session, account, verification                       (generated by the Better Auth CLI)
stories(id, type, origin_lang, source_collection, pd_source_ref, pd_notes,
        age_min, age_max, free_chapters DEFAULT 1, status, created_at, updated_at)
story_i18n(story_id, lang, slug, title, summary, about_md, status, reviewed_by, reviewed_at)
        PRIMARY KEY (story_id, lang), UNIQUE (lang, slug)
chapters(id, story_id, number)                             UNIQUE (story_id, number)
chapter_i18n(id, chapter_id, lang, title, text_md, status) UNIQUE (chapter_id, lang)
audio_assets(id, chapter_i18n_id, version, status, r2_key, bytes, duration_s, content_type)
subscriptions(id, user_id NULL, provider, provider_sub_id UNIQUE, plan, status,
        current_period_end, cancel_at, last_event_at, updated_at)
webhook_events(provider, event_id, type, occurred_at, received_at, payload)
        PRIMARY KEY (provider, event_id)
```

Timestamps are integer milliseconds; ids are ULIDs generated in the application. Pipeline-only columns (script, cast, loudness, cost, timings) arrive with `add-content-model`.

### 13. Indexing block and security headers are set at build time, default deny

`next.config.ts` `headers()` adds `X-Robots-Tag: noindex, nofollow` to every route unless the build has `ALLOW_INDEXING=true`. `robots.ts` reads the same flag. A build without the flag blocks indexing, so forgetting configuration fails safe. Only `launch-free-mvp` sets the flag, and only for production.

The same `headers()` function sets the baseline security headers: HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and a CSP without nonces. Because the App Router emits inline scripts, the nonce-free policy is `script-src 'self' 'unsafe-inline'`; the protection on public pages comes from `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` and restricted `connect-src`, `img-src`, `media-src`. Static assets are not served through the Worker, so `public/_headers` sets their caching and `X-Content-Type-Options`.

### 14. Tests follow the seams

| What                                                                          | How                                                                |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Range parsing, signature verification, event ordering, entitlement, allowlist | Vitest unit tests on pure functions                                |
| `handleStream`, `processBillingEvent`                                         | Vitest in the Workers runtime with local D1 and R2                 |
| Sign-in, cached page and revalidation, playing and seeking a paid file        | Playwright against `pnpm preview` with seeded data                 |
| Locked-screen playback                                                        | Manual checklist on an iPhone and an Android phone against staging |

In development and preview, the magic-link sender logs the link instead of sending email, which lets the end-to-end test complete sign-in without a mailbox.

### 15. Bundle budget is read from wrangler

`scripts/check-bundle-size.ts` runs `wrangler deploy --dry-run` on the built output and parses the reported compressed size, the same number Cloudflare enforces. It fails above 7 MiB, and it fails if the number cannot be parsed.

### 16. CI on GitHub Actions

Checks on every push; deploy to staging from `main` (apply migrations, then deploy); production deploy started manually. This assumes GitHub as the host (`docs/implementation-plan.md`, decision F). If the owner chooses another host, only the workflow file changes.

## Risks / Trade-offs

- [TypeScript 7 breaks part of the toolchain] → Fall back to 6.x on the first failure; record it. No product impact.
- [better-auth does not behave when constructed per request, or its bundle is large] → This is what the spike is for. Fallback: hand-written magic-link and Google flows on the same tables; several days of work, known design.
- [iOS Safari rejects the stream: wrong `206` details, or cookies not sent on media requests] → Test early (task group 9 before polishing anything else). Fallback: short-lived signed token in the stream URL, verified by the same handler.
- [The page cache serves stale content after revalidation] → Verified explicitly on staging. Fallback: revalidate by path as well as by tag; in the worst case, a short time-based revalidation.
- [`next.config.ts` headers are not applied to every Worker-served response under OpenNext] → Verified on staging for a page, an API route and a 404. Fallback: set the headers in the root layout's metadata and in route handlers.
- [Webhook timestamps exceed a 5-second tolerance on retried deliveries] → Tolerance is configurable; observe real sandbox deliveries, including a forced retry, and set it from evidence.
- [Sign-in on an internet-facing staging site without bot protection] → Allowlist; no email leaves for other addresses.
- [A missed cancellation event leaves a user entitled] → Grace-limited entitlement on `active`; a reconciliation job belongs to `add-subscription-checkout`.
- [`free_chapters` changes later and files sit in the wrong bucket] → Out of scope here; the publish step of the pipeline owns moving files. The stream handler decides by rule, not by bucket, so access stays correct either way.
- [The EU-jurisdiction database adds latency for readers far from Europe] → Public pages are cached, so the database is read mainly on cache misses and for signed-in features. Measure on staging; D1 read replication stays within the jurisdiction if needed.
- [`'unsafe-inline'` in the public CSP] → Accepted for cacheable pages that render only reviewed content; strict nonce-based CSP on `/account` and `/admin` when they exist.

## Migration Plan

1. Create staging resources; deploy the scaffold; add features in the order of `tasks.md`, deploying to staging after each task group.
2. Create production resources and deploy once everything passes on staging. Production remains unindexed and allowlisted.
3. Rollback: `wrangler rollback --env <env>` returns to the previous Worker version. Migration 0001 only creates tables, so no schema rollback is needed. If the stack fails the spike outright, the resources are deleted and the site plan's stack decision is reopened with the spike report as evidence.

## Open Questions

- Does the toolchain work with TypeScript 7? (Task group 2.)
- How must Durable Object migrations be declared for each wrangler environment? (Task group 3.)
- What timestamp tolerance do real Paddle sandbox deliveries need? (Task group 8.)
- Git host and CI: GitHub assumed; the owner confirms (decision F).
- Does the owner have an iPhone and an Android phone available for the device checklist, or is a second tester needed? (Task group 12.)
