## 1. Foundations (schema, gates, pure logic)

- [x] 1.1 Migration `drizzle/0005_*.sql` (additive): `favorites`, `progress`, `email_preferences` per design decision 7; schema file `src/db/schema/accounts-data.ts` + barrel export; applied locally
- [ ] 1.2 `src/lib/auth/turnstile.ts`: the server-side verify decision function (missing token → refuse, injectable `fetch` against siteverify, `NEXTJS_ENV=development` skip, fail-closed on absent secret outside development); unit tests pin every branch with a fake fetch and no network
- [ ] 1.3 `src/lib/player/progress-sync.ts` (pure, injectable fetch/clock): winner selection (newer `updatedAt` wins, server absent → device-local, corrupt payloads ignored) + eligibility via the existing resume constants; unit tests pin each combination

## 2. Endpoints and the auth wrapper

- [x] 2.1 `POST /api/favorites` + `GET /api/favorites`: session-gated (401), zod-shaped toggle, idempotent; workers tests with session fixtures (deps-injection pattern)
- [x] 2.2 `POST /api/progress` (upsert, server receive time) + `GET /api/progress?chapter=`: session-gated, zod-bounded; workers tests pin save/load/recency overwrite/anonymous 401
- [x] 2.3 `POST /api/account/delete`: active/trialing/past_due subscription → 409 cancel-first payload; otherwise the transactional wipe of decision 5 (sessions, accounts, favorites, progress, email_preferences, listen_user_days, verification-by-email, user; `listen_events.user_id` → NULL); workers tests assert every table row-by-row and the 409 branch
- [x] 2.4 Auth route wrapper: `AUTH_LIMITER` (30/60 s, key `CF-Connecting-IP`, POSTs only, 429, skipped when binding absent or in development) + the Turnstile gate on `sign-in/magic-link` and `sign-in/social` (token stripped before forwarding, 400 on refusal); workers tests cover the limiter refusal and the missing-token refusal; `tests/workers/wrangler.jsonc` gains the `ratelimits` binding
- [x] 2.5 `wrangler.jsonc`: `ratelimits` binding restated at top level and in BOTH environments (not inherited); `pnpm cf-typegen` regenerated; typecheck green

## 3. UI: sign-in, account area, favorites, player wiring

- [x] 3.1 `src/app/[lang]/signin/page.tsx` + localized form: magic-link form + Google button + Turnstile widget (site key passed from the server page's runtime binding; dummy keys in `.dev.vars`), neutral sent-state preserved, `callbackURL` → `/{lang}/account`; `signin`/`account` message namespaces; spike `/signin` deleted; `noindex` metadata
- [x] 3.2 `src/app/[lang]/account/page.tsx` (`force-dynamic`, noindex): server session read → sign-in prompt when anonymous; favorites list with best-available-version links; client sign-out button; deletion UI with typed confirmation, 409 cancel-first message, redirect home after success
- [x] 3.3 Header "Account" link in the `[lang]` layout (no per-user state); `FavoriteToggle` client component on story and book pages (mount-time fetch, optimistic toggle, anonymous → sign-in link with return path); ISR pages untouched
- [x] 3.4 Player.tsx progress wiring: mount-time GET with 401 → device-local fallback, throttled POST + pause + `pagehide` sendBeacon, `progress-sync` winner applied at load; reporting failures swallowed; `pnpm check:bundle-size` green

## 4. Local verification

- [x] 4.1 `e2e/signin.spec.ts` reworked onto `/en/signin` (dummy widget auto-pass): link request → verify → signed-in on `/en/account`, single-use reuse refusal, sign-out, stranger refusal — all preserved behaviours
- [x] 4.2 New e2e: favorite roundtrip visible on `/en/account`; cross-context progress (second context with the same signed-in user resumes the first's position); deletion flow ends signed-out with rows gone (D1-poll assertions); full e2e + device matrix pass
- [x] 4.3 `pnpm check` green; unit + workers suites green; bundle budget unchanged
- [x] 4.4 Crawler-policy refinement: `DISALLOWED_PATHS` gains `/*/signin`, `/*/account`, `/*/admin` (design decision 6); unit + workers seo tests pin the new list

## 5. Staging, production, runbook, close-out

- [x] 5.1 CI staging deploy green (migration + binding + dummy Turnstile keys); sweep: sign-in with the challenge, favorites roundtrip, cross-context progress, deletion, robots disallows, pages/ISR/playback unchanged — and NO manual `pnpm metrics rollup` until the C10 cron-probe automation has fired (probe re-planted 2026-11-28 15:36 UTC, checked 2026-11-29 03:40 UTC)
- [ ] 5.2 Manual production deploy: migration + binding live, tables empty, sign-in fail-closed posture unchanged (allowlist on, no real Turnstile keys yet), health/noindex/isolation re-verified
- [ ] 5.3 Runbook accounts section: architecture summary, the C13 launch steps (real Turnstile keys for production, allowlist removal, Google callback URIs still pending), deletion/data-stores reference, dummy-key posture on staging
- [ ] 5.4 Close out: `openspec validate --strict` passes, all tasks checked, AGENTS.md current state updated (accounts complete at 9 requirements; player's offline-episodes scenario deferred to C15)
