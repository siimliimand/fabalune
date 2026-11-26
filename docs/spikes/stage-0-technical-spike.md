# Stage 0 Technical Spike — Report

**Date:** 2026-11-26 · **Change:** `add-platform-foundation` · **Subject:** the spike items of [`new-site-plan.md`](../new-site-plan.md) §6.5, built as a walking skeleton (design decision 1 of the change) rather than a throwaway prototype.

Everything below was verified in this repository during the change — Playwright end-to-end tests (`e2e/`), Vitest unit and Workers-runtime tests (`tests/`, `vitest.config.ts`), and a measured bundle size. Nothing is projected or estimated. Items that still need the owner's Cloudflare account, real provider credentials or physical devices are marked pending and listed in §7.

## 1. Result summary

| Spike item (site plan §6.5)         | Result                                               | Evidence                                    |
| ----------------------------------- | ---------------------------------------------------- | ------------------------------------------- |
| On-demand revalidation of ISR pages | **Proven locally**; staging check pending (task 5.6) | `e2e/revalidate.spec.ts`                    |
| D1 read and write                   | **Proven**                                           | Workers tests, seed script, story page      |
| Sign-in by emailed link             | **Proven locally**                                   | `e2e/signin.spec.ts`                        |
| Sign-in by Google                   | **Implemented, unverified** — needs real credentials | owner task 1.4, staging task 7.7            |
| Sandbox webhook updates a row       | **Implemented and tested**; simulator run pending    | unit + Workers tests; owner tasks 8.6–8.7   |
| Private R2 file, screen locked      | **Server half proven**; device checklist pending     | `e2e/stream.spec.ts`; owner tasks 12.1–12.2 |
| Bundle size under the limit         | **Proven** — 1859 KiB of the 7 MiB budget            | `scripts/check-bundle-size.ts` (§3)         |

**Verdict: no blocker found.** Every server-side risk the spike exists to retire is retired locally. What remains is environment-dependent verification — staging behaviour, real devices, real provider deliveries — blocked on owner accounts (tasks 1.1–1.6), not on technology. The G0 gate ("every spike item passes on real devices", site plan §3) is not yet met and cannot be met before staging exists.

### 1.1 On-demand revalidation

Proven locally by `e2e/revalidate.spec.ts`: after a D1 change, a reload still serves the cached page (ISR cache hit); `POST /api/admin/revalidate` (bearer token compared in constant time, body validated with zod) calls `revalidateTag(tag, "max")` and `revalidatePath`, and the fresh content is then served. Locally the first post-revalidation request was already fresh — the Durable Object queue regenerated the page before the next request arrived — so the stale-while-revalidate window is not observable locally; staging may differ, which is what task 5.6 checks.

Page data is tagged `story:<id>` and `lang:<lang>` via per-render `unstable_cache` factories (`src/lib/stories.ts`); the tag cache is OpenNext's D1 Next-mode cache (`open-next.config.ts`). Finding 9 explains why the factories are created during render.

### 1.2 D1 read and write

Workers-runtime tests apply the migrations to an empty local D1 and query all 11 tables; the seed script writes content rows; the billing tests exercise upserts, de-duplication and in-write ordering against real local D1; the story page reads through Drizzle joins.

### 1.3 Sign-in by emailed link

Proven locally by `e2e/signin.spec.ts` through the real UI: requesting the link, consuming the token from the D1 `verification` table (stored as `magic-link:<token>` in `identifier`, plain — finding 11), session cookie set. A reused link is refused (redirect `?error=INVALID_TOKEN`, no cookie, the original session survives), and sign-out loses access to `/dev`.

### 1.4 Sign-in by Google

Implemented: the provider is wired conditionally, and the allowlist hooks that guard user- and session-creation cover social providers the same way as the magic link. Unverified because it needs a real Google OAuth client with the staging redirect URI — owner task 1.4, verified on staging in task 7.7. The hooks themselves are not untested, though: `e2e/signin.spec.ts` proves the user-creation hook end to end — a non-allowlisted address receives the byte-identical neutral sign-in response, and consuming its stored-but-undelivered token is refused by the hook (redirect `?error=email_not_allowed`) without creating a single row.

### 1.5 Sandbox webhook updating a subscription row

Implemented and tested at every layer except the live sandbox exchange: Paddle HMAC verification with Web Crypto (constant-time compare, configurable timestamp tolerance, multi-signature support), zod payload parsing, race-safe upsert with an ordering guard applied in the same write, the route contract (404 unknown provider / 401 bad signature / 200 otherwise), de-duplication by event id, out-of-order events skipped, events without a user id stored unlinked. The Paddle sandbox simulator run against staging is owner tasks 8.6–8.7.

### 1.6 Private R2 file playing with the screen locked

Server half proven by `e2e/stream.spec.ts` in real Chromium: an entitled user plays the paid chapter **and seeks** — the seek issues `Range: bytes=5734400-` and is answered `206` with `Content-Range`; the initial request also carries `Range: bytes=0-` and is answered `206` (Chromium behaviour; the bare-`200` shape is verified in the Workers tests). Signed-in without a subscription → `403`; signed-out → `401`; free chapter → `302` to the public URL before any auth check. Entitlement is the single `isEntitled()` function, so paid audio still leaves the private bucket only through the Worker after the entitlement check (hard constraint, site plan §9). Lock-screen playback, lock-screen controls and seeking on real iPhone/Android are the manual checklist (tasks 12.1–12.2, against staging).

### 1.7 Bundle size

Measured, not estimated: **1859.06 KiB (~1.8 MiB) compressed** of the 7 MiB fail line — §3.

## 2. Versions used

As pinned in `package.json` (plan §3; deviations in §5):

| Component                                      | Version          |
| ---------------------------------------------- | ---------------- |
| Node.js                                        | 22               |
| pnpm                                           | 9.15.9           |
| Next.js                                        | 16.4.6           |
| React                                          | 19.3.1           |
| TypeScript                                     | 7.0.2            |
| `@opennextjs/cloudflare`                       | 1.20.19          |
| wrangler                                       | 4.168.0          |
| `create-cloudflare` (scaffold only)            | 2.75.1           |
| `drizzle-orm` / `drizzle-kit`                  | 0.45.4 / 0.31.11 |
| `better-auth` / `@better-auth/drizzle-adapter` | 1.7.28           |
| zod                                            | 4.6.7            |
| Vitest / `@cloudflare/vitest-plugin`           | 4.1.12 / 1.9.2   |
| Playwright                                     | 1.65.1           |
| Biome                                          | 2.6.9            |

TypeScript 7.0.2 works across `tsc`, `next build`, `drizzle-kit`, Vitest, Playwright and `tsx`. The plan §3 contingency ("otherwise pin the last 6.x") was not needed.

## 3. Bundle size

The compressed Worker measures **1859.06 KiB (~1.8 MiB)**; raw size 5287 KiB. This is the full application — better-auth, the billing adapter, the stream endpoint and the auth pages included. It uses 26% of the 7 MiB line that CI enforces (the Workers hard limit is 10 MiB; plan §8).

Measurement follows design decision 15: `scripts/check-bundle-size.ts` runs `wrangler deploy --dry-run` on the built output, parses the compressed size Cloudflare itself reports, and fails `pnpm check` above 7 MiB — or when the size cannot be parsed at all.

## 4. Findings

Verified during the change; each would otherwise cost the next change a day of rediscovery.

1. **`create-cloudflare` 2.75.1 defaults the Next adapter to vinext.** The OpenNext variant must be selected explicitly with `--variant=opennext` (task 2.1).
2. **The Cloudflare vitest package changed.** `@cloudflare/vitest-pool-workers` is renamed and frozen; the maintained package is `@cloudflare/vitest-plugin` 1.9.2 with the `cloudflareTest()` plugin (`vitest.config.ts`). The old `miniflare.d1Databases` migrations recipe is gone: the pattern is `readD1Migrations()` at config load → a JSON binding `TEST_MIGRATIONS` → `applyD1Migrations()` from `"cloudflare:test"` inside the test.
3. **TypeScript 7.0.2 works everywhere it is used** — `tsc --noEmit`, `next build`, `drizzle-kit`, Vitest, Playwright, `tsx`. No 6.x fallback (§2).
4. **The Better Auth CLI npm package is `auth`**, not `@better-auth/cli`. The schema is generated without a database (Generate-Without-DB mode): `pnpm dlx auth@1.7.28 generate --config src/lib/auth/config.ts --output src/db/schema/auth.ts --adapter drizzle --dialect sqlite --yes`. `drizzle-kit` numbers its migrations from `0000`, not `0001` as the plan's table assumed.
5. **wrangler environment inheritance, verified from the wrangler 4.168.0 source** (the docs omit `d1_databases` and `images`): inheritable top-level keys are `main`, `compatibility_date`, `compatibility_flags`, `assets`, `migrations`, `observability`, `upload_source_maps`; **every binding** — `d1_databases`, `r2_buckets`, `durable_objects`, `services`, `images`, `vars` — must be restated per `env`. Durable Object migrations are declared top-level only; tag `v1` runs once per environment (`wrangler.jsonc`).
6. **`opennextjs-cloudflare deploy` does not build.** It populates the cache and runs `wrangler deploy` on an existing build; the explicit `opennextjs-cloudflare build` step is mandatory, and CI order is migrate → build → deploy (`.github/workflows/deploy-staging.yml`).
7. **OpenNext 1.20 warns that Cache Components are not fully supported on Cloudflare**, so the classic recipe stands: `unstable_cache`, not `use cache` (plan §7.2 already assumed this). `revalidateTag(tag, "max")` stale-while-revalidate **is** supported by the D1 tag cache (stale/expire columns). The populate-cache step auto-creates the revalidations table in `NEXT_TAG_CACHE_D1` on preview/deploy.
8. **Next.js 16.4 specifics:** route params are Promises (`await params`); a `headers()` source of `"/"` matches only the root (path-to-regexp anchors patterns), so `"/:path*"` is required to cover all routes; `robots.ts` with `disallow: []` emits no Disallow lines (`src/app/robots.ts`); `headers()` may be synchronous (`next.config.ts`).
9. **Tagging database rows:** `unstable_cache` tags are fixed when the cached function is created, so a page cannot tag per-story from a cached lookup alone. The pattern used (`src/lib/stories.ts`): create the `unstable_cache` instance during render, in a per-render factory with the story id in scope, after a tiny uncached id lookup. The lookup runs only on ISR cache misses, so it adds no per-hit cost.
10. **workerd/OpenNext re-chunks stream bodies:** a `Content-Length` set by the route handler does not survive transit (`transfer-encoding: chunked`). The stream contract (including `Content-Length` on 200/206) is therefore asserted at the handler level in the Workers tests, not end to end. `Content-Range` survives and is what clients need to seek.
11. **better-auth 1.7.28 internals, read from its source:** `sendMagicLink`'s return value is discarded and the plugin always answers `{ status: true }`, so the allowlist's silent refusal in the sender keeps responses identical for allowed and refused addresses; the verification token is stored **plain** in `verification.identifier` as `magic-link:<token>`; a consumed token redirects to `?error=INVALID_TOKEN` without setting a cookie; `baseURL` is inferred from the request origin when unset, so `BETTER_AUTH_URL` is recommended for stable callback URLs in deployments; the magic-link endpoints are rate-limited internally (5 requests per 60 s window); and better-auth silently falls back to a public default secret when `BETTER_AUTH_SECRET` is missing — `getAuth()` throws instead (`src/lib/auth/server.ts`).
12. **The Workers vitest runtime does not apply tsconfig path aliases.** Modules tested in the Workers runtime are imported relatively; Next-side files keep `@/...` imports.
13. **Concurrent `tsc --noEmit` runs corrupt the shared `tsconfig.tsbuildinfo`** and produce phantom TS2339 errors. Parallel work sessions must use `--incremental false`.
14. **Local machine quirks recorded for the next session:** port 3000 is occupied (`next dev` lands on 3001); `pnpm preview` serves on 8787; the full Playwright suite is pinned to `workers: 1` because two specs share the fixed allowlisted e2e address and their fixtures race when run in parallel (`playwright.config.ts`).
15. **Playwright 1.65 API notes:** `beforeAll` takes no timeout argument (call `test.setTimeout()` inside the callback); `request.headerValue()` is async; a variable narrowed to `never` inside a poll closure needs a declared local to avoid the narrowing.
16. **Health build version:** `process.env.NEXT_BUILD_ID` is set to the genuine Next build id (`.next/BUILD_ID`) at module init by the `@opennextjs/aws` config adapter bundled into every server function (`dist/adapters/config/index.js:33`, verified in the compiled output `.open-next/server-functions/default/index.mjs:1400`). In any built worker the health endpoint's first resolution branch therefore wins and reports the **real Next build id** — verified live: `/api/health` returned exactly the bundle's `.next/BUILD_ID` value. The esbuild-defined `__BUILD_TIMESTAMP_MS__` stays as a fallback that is dead code in built workers (it can only win if `NEXT_BUILD_ID` were deliberately overridden as a wrangler var), and `"unknown"` occurs only under `next dev` (`src/app/api/health/route.ts`).
17. **better-auth's rate limiter is keyed per IP+path and is effectively disabled in preview.** The key is `` `${ip}|${path}` `` (`@better-auth/core`'s `createRateLimitKey`), so every sign-in attempt from one machine shares one bucket per endpoint. The magic-link limits are configured on the plugin itself (`magicLink({ rateLimit })`) — a top-level better-auth `rateLimit` config loses to plugin rules. And because better-auth's `isProduction` reads `NODE_ENV` through an indirect `process.env` reference that esbuild does not inline, while nothing in the preview wiring sets `NODE_ENV`, the limiter is not armed in the preview-based e2e at all; it arms in deployed workers (`src/lib/auth/server.ts` relaxes the plugin limit to 20/60 s in development so the e2e suites cannot exhaust the default 5/60 s budget).

## 5. Deviations from the design

All deliberate, all recorded here and in the code that implements them.

| Design said                                                            | Built instead                                                                                                   | Why                                                                                                                                                                                                            |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `story_i18n.reviewed_by` / `reviewed_at`                               | Nullable (the design listed them as plain columns)                                                              | Drafts are pre-review by definition                                                                                                                                                                            |
| Provenance columns in `stories`                                        | `source_collection`, `pd_source_ref`, `pd_notes`, `age_min`, `age_max` are `NOT NULL` from the start            | Every imported row must carry its public-domain reference                                                                                                                                                      |
| `processBillingEvent` "in one D1 batch" (design §10)                   | Two sequential conflict-guarded statements                                                                      | The gating logic (duplicate / out-of-order) decides between statements; a single literal batch cannot. Race safety is kept by guarding inside the writes; D1 applies each statement atomically                 |
| Billing provider registry (design §10)                                 | Factory registration instead of direct instances                                                                | Avoids an import cycle between the adapter and the registry                                                                                                                                                    |
| Paddle payload parsing                                                 | `zod.looseObject()` for Paddle-owned fields, `strictObject()` only for our `custom_data`                        | Paddle adds fields without notice; our own contract stays strict                                                                                                                                               |
| Signature check "reject timestamps outside the tolerance" (design §10) | Multi-`h1` verification (secret rotation) plus a symmetric replay tolerance of 5 s                              | Paddle's signature header supports several signatures; the tolerance matches Paddle's SDK default and is configurable                                                                                          |
| vitest companion package (design §3)                                   | `@cloudflare/vitest-plugin` 1.9.2, not the `vitest-pool-workers` the design names                               | The old package is renamed and frozen; finding 2                                                                                                                                                               |
| Migration numbering (plan §5)                                          | `drizzle/0000_quick_galactus.sql`, not `0001`                                                                   | `drizzle-kit` numbers from `0000`; finding 4                                                                                                                                                                   |
| `headers()` source `"/"` (design §13)                                  | `"/:path*"`                                                                                                     | path-to-regexp anchors patterns — a bare `"/"` matches only the root, so the headers would have missed every route except `/`; finding 8                                                                       |
| Decision 11's `Content-Length` on streaming responses                  | Asserted at the handler level (Workers tests), not end to end                                                   | workerd re-chunks bodies in transit; finding 10                                                                                                                                                                |
| Webhook contract "404 / 401 / 200 (accepted, duplicate, skipped)"      | `200` also covers `rejected` — a validly signed payload that fails schema validation is logged and acknowledged | Only a 2xx stops provider retries; retrying a permanently unparsable delivery would eventually get the notification destination auto-disabled, silently killing the whole billing pipeline                     |
| Decision 11's "always" headers                                         | Applied to the streaming responses (200/206) only, not to 416/302/401/403/404                                   | There is no representation behind those statuses to describe; reasoned in `src/lib/stream.ts`                                                                                                                  |
| Decision 13's header set on "every response"                           | Static assets get the baseline from `public/_headers` minus `X-Robots-Tag`                                      | Assets bypass the Worker and `_headers` is static — it cannot read the build-time `ALLOW_INDEXING` flag, so a noindex there would survive the launch build and keep crawlers from fetching rendering resources |

## 6. Answers to the open questions

The change's `design.md` posed five; `implementation-plan.md` §13 carries the same questions for Stage 0 (§7 below records what is still pending).

1. **Does the toolchain work with TypeScript 7?** Yes — 7.0.2 across the whole toolchain, no fallback (§2, finding 3).
2. **How must Durable Object migrations be declared for each wrangler environment?** Top-level declaration only; the `v1` tag runs once per environment. Related and verified from source: bindings are not inherited between top level and `env` (finding 5).
3. **What timestamp tolerance do real Paddle sandbox deliveries need?** Not answerable yet. The default is 5 s — Paddle's own SDK default — and it is configurable (`toleranceMs`, `src/lib/billing/paddle.ts`). Task 8.7 sets it from observed deliveries, including a forced retry.
4. **Git host and CI (decision F)?** Coded for GitHub: `ci.yml`, `deploy-staging.yml` and `deploy-production.yml` are written (`.github/workflows/`). The owner creates the repository and sets the secrets (tasks 1.2, 10.6); if another host wins, only the workflow files change.
5. **Are an iPhone and an Android phone available for the device checklist?** Owner question (tasks 12.1–12.2), unanswered.

## 7. Pending owner work and next actions

Everything the spike could not verify without real accounts, credentials or devices, in dependency order:

| Tasks              | What                                                                                                                               | Unblocked by      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 1.1–1.6            | Cloudflare account (Workers Paid) + `wrangler login`; GitHub repo; Resend; Google OAuth client; Paddle sandbox; allowlist decision | Owner             |
| 3.1–3.2, 3.6       | Staging D1 and buckets; deploy the placeholder to staging                                                                          | 1.1               |
| 4.4, 4.6 (staging) | Apply migration 0001 to the staging database; seed it                                                                              | 3.1–3.2           |
| 5.6, 6.5, 7.7, 9.7 | Staging verification: ISR/revalidation, headers, both sign-ins, playback and seek                                                  | 3.6               |
| 8.6–8.7            | Sandbox notification destination; simulator scenarios incl. replay and forced retry; set the tolerance from evidence               | 1.5, 3.6          |
| 10.6               | CI failure drill (failing test must block the deploy)                                                                              | 1.2               |
| 11.1–11.4          | Production resources, secrets, deploy, isolation checks                                                                            | staging green     |
| 12.1–12.2          | Device checklists (iPhone Safari, Android Chrome) against staging                                                                  | 9.7, a real phone |

Task 12.5 (`pnpm check` + `openspec validate add-platform-foundation --strict`) was executed on 2026-11-26 after this report was written; the recorded results are in §8.

### 7.1 Follow-ups carried forward

Improvements the validation audit (2026-11-26, five parallel auditors over spec coverage, design fidelity, security, code/test quality and task fullness) judged real but out of this change's scope — none blocks archiving:

| Where it belongs            | What                                                                                                                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `add-content-model`         | Consolidate the three in-repo ULID generators (`src/lib/billing/process.ts`, `scripts/seed.ts`, `e2e/revalidate.spec.ts`) into one helper                                               |
| `add-content-model`         | Validate `audio_assets.r2_key` shape at the pipeline write boundary (today only the seed script writes keys; the stream 302 builds `Location` from it)                                  |
| `add-subscription-checkout` | Bound `past_due` by `currentPeriodEnd + grace` like `active` (a lost final webhook currently entitles forever)                                                                          |
| `add-subscription-checkout` | Consider a dead-letter record for schema-rejected webhook payloads (today: log + acknowledge)                                                                                           |
| Staging setup (3.x/7.7)     | Set the magic-link plugin's `storeToken: "hashed"` before real email flows, reworking `e2e/signin.spec.ts`'s token read in the same step                                                |
| Staging verification        | Confirm the rate limiter arms on deployed workers (`NODE_ENV=production`) and does not interfere with the 12.1–12.2 checklists (finding 17)                                             |
| Task 11.4                   | Evidence should include a sandbox-signed delivery being rejected by production (the sandbox/live secret split is owner configuration)                                                   |
| Ops note                    | A failed Resend send surfaces only in Worker logs (better-auth answers a null-body 500); the sign-in UI stays neutral by design                                                         |
| Ops note                    | `/api/health` performs an unauthenticated D1 round-trip; add a Cloudflare-side rate limit if it ever becomes noisy                                                                      |
| Backlog                     | Unit tests for the Google hook → 403 path (or verify via staging task 7.7); direct tests for `stories.ts`' newest-ready pick and `isLang`; failure-path tests for the two check scripts |
| Backlog                     | Deduplicate the e2e D1 helper block (~60 lines ×3) into `e2e/helpers/d1.ts`; the `/dev/stream-test` page mirrors `stories.ts`'s version pick                                            |

## 8. Validation record (task 12.5, executed and re-executed 2026-11-26)

- `pnpm check` — TypeScript 7.0.2 strict typecheck, Biome, **166 tests in 13 files** (Vitest unit + Workers-runtime on real local D1/R2), edge-runtime check, bundle gate: **1859.13 KiB gzip of the 7 MiB budget**.
- Playwright end to end, real Chromium against the preview Worker: **18/18 passed** — smoke 6 (unknown story/lang 404, indexing/security headers, robots.txt, health incl. `buildVersion` byte-identical to `.next/BUILD_ID`), revalidate 3, signin 5 (allowlisted flow, link-reuse refusal, sign-out, and the allowlist refusal proof), stream 4 (play + seek → 206, 403, 401, free 302).
- `openspec validate --changes --strict` and `--specs --strict` — the change and all 14 baseline specs valid.
- Live probes against the preview Worker: 404 for unknown story and unknown language; the full header set including `X-Robots-Tag: noindex, nofollow` on normal **and** 404 responses; `Disallow: /` robots; `/api/health` 200 with `dbReachable: true`.

### 8.1 Validation audit

After 12.5, five parallel read-only auditors re-checked the change: spec coverage (all 22 delta scenarios have real implementation — none missing; the remainder need staging, real credentials, a pushed repo or devices), design fidelity (all 16 decisions realised; every substantive deviation is in §5), security (pass — silent allowlist refusal, fail-closed webhook verification, genuinely constant-time compares, entitlement ordering, secrets hygiene, all verified against the code and better-auth 1.7.28's source), code/test quality, and task fullness (every checked task substantive; none of the unchecked tasks locally doable). The findings were fixed and re-gated — webhook schema-rejection handling, the finding-16 correction above, the refusal e2e, security headers on static assets, the launch-time robots disallow list, a CI migration-drift gate, build steps in the deploy scripts, the removal of the unused `resend` dependency — and what remains is carried in §7.1.

Next action: the owner runs task 1.1; from there the coordinator resumes task group 3 and works down the table.
