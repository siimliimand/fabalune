## 1. Prerequisites (owner)

- [ ] 1.1 Create or choose the Cloudflare account, enable the Workers Paid plan, and run `wrangler login` on the development machine
- [x] 1.2 Create a private GitHub repository, add it as `origin`, and push `main` (decision F in `docs/implementation-plan.md`)
- [x] 1.3 Create a Resend account and an API key
- [ ] 1.4 Create a Google Cloud OAuth client with redirect URIs for `http://localhost:3000` and the staging address (`/api/auth/callback/google`)
- [x] 1.5 Create a Paddle sandbox account and an API key
- [x] 1.6 Decide the allowlisted sign-in addresses for staging and production

## 2. Scaffold and toolchain

- [x] 2.1 Generate a Next.js app for the Workers platform with `create-cloudflare` in a temporary directory and copy it into the repository root, merging `.gitignore` and leaving `docs/`, `openspec/`, `AGENTS.md` and `.opencode/` untouched
- [x] 2.2 Move the application to the `src/` layout of `docs/implementation-plan.md` §4 and remove demo content
- [x] 2.3 Pin exact dependency versions (`docs/implementation-plan.md` §3) and set the `packageManager` field
- [x] 2.4 Try TypeScript 7.0.2 with `next build` and `drizzle-kit`; if anything fails, pin the last 6.x and note the reason for the spike report
- [x] 2.5 Configure Biome (lint and format) and add `lint` and `format` scripts
- [x] 2.6 Configure Vitest 4.1 with a unit project and a Workers-runtime project (`@cloudflare/vitest-pool-workers`), each with one passing sample test
- [x] 2.7 Configure Playwright to run against `pnpm preview`, with one passing smoke test
- [x] 2.8 Add a check that fails when any file under `src/` declares the edge runtime
- [x] 2.9 Add the `pnpm check` script: typecheck, lint, unit tests, edge-runtime check
- [x] 2.10 Add `.env.example` listing every variable without values; confirm `.env*`, `.dev.vars`, `.open-next/` and `.wrangler/` are git-ignored
- [x] 2.11 Confirm `pnpm dev` and `pnpm preview` both serve the placeholder home page

## 3. Cloudflare resources and staging deploy

- [x] 3.1 Create the staging application database with `wrangler d1 create fabaluna-db-staging --jurisdiction=eu` and the tag-cache database `fabaluna-tags-staging`
- [ ] 3.2 Create the staging buckets `fabaluna-cache-staging`, `fabaluna-public-staging` and `fabaluna-private-staging`; confirm the private bucket has no public access
- [x] 3.3 Write `wrangler.jsonc` with local defaults and `env.staging`: Worker name, compatibility date and `nodejs_compat`, assets, self-reference service, D1, R2 and Durable Object bindings, observability enabled
- [x] 3.4 Write `open-next.config.ts` with the R2 incremental cache, the Durable Object queue and the D1 tag cache
- [x] 3.5 Generate binding types with `wrangler types` into `cloudflare-env.d.ts` and add a `cf-typegen` script
- [ ] 3.6 Deploy the placeholder to staging with `opennextjs-cloudflare deploy --env=staging` and confirm it responds; record how the Durable Object migration had to be declared

## 4. Database

- [x] 4.1 Add `drizzle.config.ts` and `src/db/client.ts` with per-request `getDb()` and `getDbAsync()` (no global client)
- [x] 4.2 Add the CLI-only Better Auth configuration and generate the auth tables as a Drizzle schema in `src/db/schema/auth.ts`
- [x] 4.3 Write the content and billing schema of design decision 12 in `src/db/schema/`
- [x] 4.4 Generate migration 0001 with `drizzle-kit generate` and apply it to the local and staging databases
- [x] 4.5 Add a test that applies all migrations to an empty database and queries every table
- [x] 4.6 Write `scripts/seed.ts`: one published English tale, one published English book with three chapters, one draft story, audio asset rows, and upload of a generated 12-minute test MP3 (mono, 96 kbps CBR) to the public and private buckets; runnable against local and staging

## 5. Cached story page and revalidation

- [x] 5.1 Add the `[lang]` layout that returns 404 for languages that are not enabled (English only for now)
- [x] 5.2 Add `/[lang]/stories/[slug]` reading the story from D1, with `generateStaticParams` returning an empty array, 404 for unknown or unpublished stories, and data tagged `story:<id>` and `lang:<lang>`
- [x] 5.3 Add `POST /api/admin/revalidate`: bearer token compared in constant time, body validated with zod (`tags`, `paths`), calling `revalidateTag(tag, "max")` and `revalidatePath`
- [x] 5.4 Unit-test the token check and body validation of the revalidation endpoint
- [x] 5.5 Add a Playwright test: page renders, a database change is not visible, revalidation is requested, the change is visible; and revalidation without a token returns 401
- [ ] 5.6 Verify on staging: first request generated and second served from cache (response cache header), a story inserted after deployment is served without redeploying, and an edited story updates after revalidation

## 6. Indexing block, security headers, health

- [x] 6.1 Add `X-Robots-Tag: noindex, nofollow` to all routes in `next.config.ts` unless the build has `ALLOW_INDEXING=true`, and a `robots.ts` that disallows everything under the same condition
- [x] 6.2 Add the baseline security headers and the nonce-free content security policy of design decision 13
- [x] 6.3 Add `public/_headers` for immutable caching of `/_next/static/*` and `X-Content-Type-Options` on static assets
- [x] 6.4 Add `GET /api/health` returning the build version and database reachability (200 or 503), with a test for both outcomes
- [ ] 6.5 Verify on staging that the headers are present on a page, an API route and a 404 response; if not, apply the fallback from the design and record it

## 7. Sign-in

- [x] 7.1 Add `getAuth()` constructing better-auth per request with the Drizzle adapter and database sessions, and the `/api/auth/[...all]` route
- [x] 7.2 Add the magic-link plugin with a Resend sender; in development and preview, log the link instead of sending
- [x] 7.3 Add Google sign-in
- [x] 7.4 Enforce `AUTH_ALLOWED_EMAILS` in the magic-link sender and in the user-creation and session-creation hooks, with unit tests for allowed, refused and case-insensitive matching
- [x] 7.5 Add a minimal sign-in page and a private `/dev` page showing the session with a sign-out button
- [x] 7.6 Add a Playwright test: request a link, open it, see the session; reuse the link and get refused; sign out and lose access to `/dev`
- [ ] 7.7 Set the staging auth secrets and verify both sign-in methods on staging, including refusal of an address that is not allowlisted

## 8. Payment webhook

- [x] 8.1 Define `BillingProvider` and `BillingEvent` in `src/lib/billing/` and a provider registry
- [x] 8.2 Implement Paddle signature verification with Web Crypto, with unit tests for a valid signature, a tampered body, a wrong secret, a malformed header and an expired timestamp
- [x] 8.3 Implement the Paddle event parser for subscription events, validated with zod, with tests on sample payloads
- [x] 8.4 Implement `processBillingEvent` as one D1 batch, with Workers-runtime tests: new event, duplicate event, older event after a newer one, event without a user id
- [x] 8.5 Add `POST /api/webhooks/[provider]` reading the raw body: 404 for an unknown provider, 401 for a failed signature, 200 otherwise
- [ ] 8.6 Create a sandbox notification destination pointing at staging and set `PADDLE_WEBHOOK_SECRET` for staging
- [ ] 8.7 Run the webhook simulator scenarios for subscription created, renewed, past due and canceled; confirm the subscription row after each and the stored events; replay one event to confirm de-duplication; record the timestamp tolerance that real deliveries need

## 9. Entitlement and paid audio stream

- [x] 9.1 Implement `isFreeChapter` and `isEntitled` with unit tests covering every subscription status, period end, and the grace period
- [x] 9.2 Implement range-header parsing with unit tests: no header, start-end, open-ended, suffix, the `bytes=0-1` probe, unsatisfiable, malformed, multiple ranges
- [x] 9.3 Implement `handleStream(request, deps)` with Workers-runtime tests for 404, the free-chapter redirect, 401, 403, 200, 206 with correct `Content-Range` and length, 416, and `HEAD`
- [x] 9.4 Add the `/api/stream/[assetId]` route wiring the session, the database and the private bucket into `handleStream`
- [x] 9.5 Add a private `/dev/stream-test` page with `<audio>` elements for the free tale, a free chapter and a paid chapter
- [x] 9.6 Add a Playwright test: an entitled user plays and seeks the paid chapter; a signed-in user without a subscription gets 403; a signed-out request gets 401
- [ ] 9.7 Deploy to staging, link a simulated subscription to the test user, and confirm playback and seeking in a desktop browser

## 10. Bundle budget and continuous integration

- [x] 10.1 Write `scripts/check-bundle-size.ts` reading the compressed size from `wrangler deploy --dry-run`, failing above 7 MiB or when the size cannot be read, and add it to `pnpm check`
- [x] 10.2 Add `deploy:staging` and `deploy:prod` scripts that apply pending migrations and then deploy, stopping if the migration fails
- [x] 10.3 Add a GitHub Actions workflow running `pnpm check` and a build on every push
- [x] 10.4 Add deployment to staging from `main` after the checks pass, using repository secrets for the Cloudflare token and account id
- [x] 10.5 Add a manually started production deployment that runs the Playwright tests first
- [ ] 10.6 Push a commit with a deliberately failing test on a branch and confirm that the checks fail and nothing is deployed

## 11. Production environment

- [ ] 11.1 Create the production databases (application database with `--jurisdiction=eu`) and buckets
- [ ] 11.2 Add `env.production` to `wrangler.jsonc` and set the production secrets, with its own auth secret, revalidation token and allowlist
- [ ] 11.3 Apply migrations and deploy production; confirm the health endpoint, the noindex header and the refusal of a non-allowlisted address
- [ ] 11.4 Confirm isolation: data written in staging is absent from production, and a sandbox webhook sent to production is rejected

## 12. Device tests and spike report

- [ ] 12.1 Run the device checklist on an iPhone (Safari) against staging: play the paid chapter, lock the screen for five minutes, use lock-screen play and pause, seek forwards and backwards, switch apps and return, resume after an interruption (owner)
- [ ] 12.2 Run the same checklist on an Android phone (Chrome)
- [x] 12.3 Write `docs/spikes/stage-0-technical-spike.md`: result per item of site plan §6.5, versions used, measured bundle size, deviations from this design, and answers to its open questions
- [x] 12.4 Update `docs/implementation-plan.md` §13 with the answers, add the spike report to `docs/README.md`, and update the current state in `AGENTS.md`
- [x] 12.5 Run `pnpm check` and `openspec validate add-platform-foundation --strict`; confirm every requirement of the `platform-foundation` delta has passing evidence
