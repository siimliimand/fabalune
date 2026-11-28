## Context

- **What exists**: Stage 0's better-auth 1.7.28 setup is production-shaped but surface-less — per-request auth construction (`src/lib/auth/server.ts`), magic link with a two-gate allowlist (sender + `user.create`/`session.create` hooks), Google sign-in when credentials exist, single-use 5-minute links, database sessions on `__Secure-` cookies. The spike's `/signin` page sits OUTSIDE `[lang]` (deliberately untranslated plumbing) and lands on `/dev`; `e2e/signin.spec.ts` drives it against the preview Worker with the link read out of local D1. `src/lib/player/resume.ts` documents the device-local store and explicitly reserves signed-in cross-device resume for this change. The stream route shows the server-side session-read pattern; C10's tracker shows the sendBeacon pattern; pages pass `chapterI18nId` (not `chapters.id`) — the id the progress table must key on.
- **The baselines**: `accounts` has eight requirements — adult-only data, passwordless sign-in (magic link + Google), single-use expiring links, abuse protection (bot challenge + rate limits), revocable sessions, favorites, opt-in email, account deletion. Stage 0 implemented the first five server-side; favorites and deletion have no code; opt-in email is C12's row. `player`'s "Resume" pins both halves: device-local for anonymous (done in C07), server-side for signed-in (this change).
- **§9.2 says this change completes `accounts` AND `player`.** Two requirement behaviours land elsewhere and are recorded as amendments: "Opt-in email" (opt-in UI, weekly sending, one-click unsubscribe are C12's row) and "Installable with offline episodes" (offline episodes for subscribers are C15's row). Everything else in both capabilities is implemented here or already done.
- **ISR constrains every per-user pixel**: public pages are ISR-cached and shared across visitors, so session state can never be baked into them. The header link, hearts and player sync must resolve state client-side; the account page alone may render per-user because it is excluded from robots and made dynamic.
- **privacy-security binds the design**: accounts are for adults; no child data; deletion removes personal data; the device-local resume exception already exists. Server-side progress rows are account data of the kind the Resume baseline explicitly requires.
- **The rate-limiting binding**: the wrangler schema's `ratelimits` array (items `{name, namespace_id, simple: {limit, period: 10|60}}`) is NOT inherited by named environments — it must be restated in staging and production. The API additionally requires `namespace_id` to be a string containing a positive integer (error 10021 on anything else — learned on the first staging deploy, amendment below), and bindings sharing a `namespace_id` on one account share counters, so staging uses `1001` and production `1002`. Miniflare/workerd emulates it, so workers tests and the preview can exercise it. Better-auth's own in-isolate limiter stays as a second layer (it resets per isolate in Workers — the binding is the durable one).
- **Turnstile**: server-side verification via the siteverify endpoint needs only `fetch`; the widget script loads on the sign-in page. Cloudflare publishes documented dummy key pairs that always pass — the established way to keep dev, e2e and staging testable without real keys.

## Goals / Non-Goals

**Goals:**

- `accounts` complete except the C12 email row: real sign-in surfaces, favorites end to end, signed-in resume across devices, deletion with the subscription guard, abuse protection with real teeth.
- ISR untouched: story pages stay cached; per-user state arrives client-side or on the one dynamic account page.
- Privacy exact: deletion wipes identity everywhere it is stored; anonymous behavior unchanged.

**Non-Goals:**

- No opt-in email UI, sending or unsubscribe (C12); `email_preferences` is created empty per the plan's migration row.
- No offline episodes, MP3 download, or paywall UI (C15).
- No opening of sign-ups: the allowlist mechanism stays exactly as is; production still refuses strangers until C13's launch build removes it (runbook step). Google sign-in on the custom domains stays blocked on the two pending console callback URIs (owner track, unchanged).
- No subscription management UI (C14: portal link placeholder at most), no listening-stats display on the account page, no favorites on catalog cards (story and book pages only).

## Decisions

### 1. Per-language routes; the spike page is removed

Sign-in and account live at `/<lang>/signin` and `/<lang>/account` — in the language tree, localized, validated by the layout's `isLang` gate like every other page. The spike's top-level `/signin` is deleted and `e2e/signin.spec.ts` reworked onto `/en/signin`; the magic-link and Google `callbackURL` become `/{lang}/account`, so the emailed link lands where the account is. The header gains a plain "Account" link (no per-user state — ISR-safe); signed-out visitors who follow it get the account page's sign-in prompt. The old page's neutral "check your inbox" behaviour (identical response for allowed and refused addresses) is preserved verbatim.

### 2. Abuse protection: one wrapper, two gates, both fail-closed off-dev

`src/app/api/auth/[...all]/route.ts` wraps `auth.handler`:

- **Rate limit** (`AUTH_LIMITER`, `simple: {limit: 30, period: 60}`, keyed by `CF-Connecting-IP`): every POST is limited; GETs are not. The binding is skipped when absent (local `next dev` has no bindings) or when `NEXTJS_ENV === "development"` — the same relaxation pattern the auth config already uses for cookies and the plugin limiter. Exceeding it answers 429.
- **Turnstile gate**: POSTs to `sign-in/magic-link` and `sign-in/social` must carry a `turnstileToken` field; the wrapper verifies it against siteverify (secret + token + IP) through an injectable `fetch` before forwarding the body without it. Missing/invalid → 400 and better-auth never runs, so no email is sent (the baseline's scenario). In staging/production an absent `TURNSTILE_SECRET_KEY` refuses the send (fail-closed); in development it is skipped so `next dev` works offline.
- **Keys**: dev, e2e and staging use Cloudflare's documented always-pass dummy pair; production's real keys are a C13 launch step (runbook). The site key reaches the form as a prop from the server page (runtime binding read), not a build-time `NEXT_PUBLIC_*` — the same runtime-origin logic as `SITE_URL`, and the plan's env-table name is amended accordingly.
- **Allowlist**: untouched, still fail-closed, still staging-only in practice.

### 3. Favorites: story-scoped, client-resolved, best-available links

`favorites(user_id, story_id, created_at)` with the pair as PK — favorites are per story, not per language version (site plan §'s `favorites(user_id, story_id)`). Endpoints: `POST /api/favorites` `{storyId, favorite}` → 204, and `GET /api/favorites` → the id list; both 401 when anonymous. The heart is a client component on story and book pages that fetches the list on mount (401 → renders a sign-in link carrying the current path as the post-sign-in return), toggles optimistically, and swallows failures on revert. The account page lists favorites with best-available-version links: the current language's published version preferred, else any published version — a favorite never disappears because the viewer switched language. The account page is `force-dynamic` with the stream route's server-side session read; a missing session renders the sign-in prompt with zero data.

### 4. Progress: server rows keyed by chapter language-version, newest-write-wins

`progress(user_id, chapter_i18n_id, position_s, updated_at)` — the PK pair; `chapter_i18n_id` because that is the id pages already pass the player and the id analytics uses. `POST /api/progress` `{chapterI18nId, positionSec}` upserts with server receive time (client clocks never decide recency); `GET /api/progress?chapter=<id>` returns the row or nothing; both 401 when anonymous. `src/lib/player/progress-sync.ts` is pure with an injectable fetch: pick the newer of device-local and server positions (server absent → local, so a position earned anonymously survives the first sign-in); apply the existing 5 s / end-guard eligibility at apply time, so a stored tail position never resumes. Player wiring: GET on mount (401 → exactly today's behaviour), throttled saves on the existing 5 s cadence plus pause and `pagehide` (sendBeacon, the `/api/listen` pattern — same-origin cookies ride along). Completion clears the local store as today; the server's tail row simply never passes eligibility.

### 5. Deletion: one transactional wipe, identity nulled not erased from aggregates

`POST /api/account/delete`, session-gated. If a subscription row holds status `active`, `trialing` or `past_due` → 409 and the UI tells the user to cancel first (the baseline's scenario; the portal itself arrives with C14). Otherwise one `db.batch` (transactional on the binding): `session`, `account`, `favorites`, `progress`, `email_preferences`, `listen_user_days` rows and the `user` row deleted; `verification` rows whose `json_extract(value, '$.email')` matches deleted (magic-link tokens embed the address); `listen_events.user_id` set to NULL — the events stop identifying the person while the anonymous aggregates stay honest. The client confirms with a typed confirmation (the email address), then signs out and redirects home.

### 6. Crawler policy learns the language-prefixed private paths

`Disallow: /account` does not match `/en/account`, so `DISALLOWED_PATHS` gains the wildcard forms `/*/signin`, `/*/account`, `/*/admin` (Google's robots wildcard) beside the bare ones. Behaviour is unchanged — the same areas are excluded, now under both spellings — so this implements the baseline crawler policy more completely and needs no delta; unit tests pin the new list.

### 7. Storage (additive migration, file `drizzle/0005_*.sql`)

`favorites`, `progress`, `email_preferences(user_id PK, weekly_opt_in, updated_at)` — the third per the plan's migration row, created here and unused until C12. No new vocabularies; drizzle schema files extend `src/db/schema/` (a new `accounts-data.ts` beside `auth.ts`/`billing.ts`), the generated SQL is committed, and the migration applies additively to local, staging and production.

### 8. Verification posture

- **Unit**: progress-sync winner/eligibility logic; the Turnstile gate's decision function (missing token, failed verify, dev skip, missing secret in production) with an injectable fetch and no network.
- **Workers tests** (the `handleStream`/`handleListen` deps-injection pattern; session fixtures inserted directly): progress save/load/upsert-recency/401, favorites toggle/idempotence/401, deletion — refused with an active subscription, wipes every table when not (rows asserted gone, `listen_events.user_id` null, verification rows gone), rate-limit refusal when the limiter says stop, Turnstile refusal without a token (tests/workers config gains the `ratelimits` binding so Miniflare emulates it).
- **E2E**: signin.spec reworked onto `/en/signin` with the dummy widget (auto-passes, no interaction) — link request, verify, single-use reuse refusal, sign-out, stranger refusal all preserved; new: favorite → appears on `/en/account`; progress across two contexts with the same signed-in user (the cross-device scenario, proven locally); deletion ends in signed-out state with the data gone (D1-poll assertions, the spec's existing helper pattern).
- **Local gates**: `pnpm check` green, bundle budget re-checked, device matrix unchanged.

### 9. Staging sweep, production deploy, and the C10 probe caveat

CI deploys staging (migration + binding + dummy Turnstile keys); the sweep exercises sign-in with the challenge, favorites, cross-context progress, deletion, the robots file's new disallows, and re-checks pages/ISR/playback — **without running `pnpm metrics rollup`**: the C10 nightly-cron probe (deletable by any rollup run, re-planted 2026-11-28 15:36 UTC) must survive until automation `aut_222cb0416001SsVDQpCgmYyneT` checks it 2026-11-29 03:40 UTC. Production deploys after: migration + binding live, tables empty, sign-in still refuses everyone (allowlist unchanged, no real Turnstile keys yet — the send path is fail-closed), health/noindex/isolation posture re-verified, analytics untouched.

## Risks / Trade-offs

- [The auth wrapper breaks a better-auth endpoint] → the wrapper intercepts only POST bodies of two named paths for Turnstile and all POSTs for the limiter; the e2e signin flow plus the workers tests exercise the rest (get-session, sign-out, verify) against the real handler.
- [Turnstile dummy keys leak into production] → keys are per-environment secrets/vars, the production values are a runbook launch step, and the sweep asserts staging's key is the documented dummy (grep the page HTML).
- [Rate limiting locks out real users] → 30 POSTs/60 s per IP is far above a human's sign-in cadence, and GETs are unlimited; the limiter also fails open when the binding is absent so a config mistake cannot brick auth in dev.
- [Progress conflicts between devices] → server receive time decides; worst case one device's stale position overwrites a newer one written seconds earlier — the eligibility guards and the bedtime use case make this invisible.
- [Deletion misses a store] → the wipe is one named list asserted table-by-table in the workers test; new per-user tables land with a deletion entry added in the same change that creates them (noted in design as a standing rule for C12/C14).
- [ISR pages start fetching per-user state] → the heart's GET and the player's GET are small, session-gated and cacheable-nothing; they fire only on pages the visitor opened anyway.

## Migration Plan

1. Local: migration 0005 applied; unit + workers suites green; e2e (reworked signin + new accounts flows) green; `pnpm check` green with the bundle re-check.
2. CI staging deploy green (migration, `ratelimits` binding restated, dummy Turnstile keys); sweep per decision 9 — no manual rollup until the C10 probe check has fired.
3. Manual production deploy: migration + binding live; tables empty; sign-in fail-closed posture unchanged; health/noindex/isolation re-verified.
4. Rollback: redeploy the previous Worker and drop the `ratelimits` lines; the additive tables are inert. The moved sign-in routes are the only URL change and nothing links to the old one but the removed spike page.

## Open Questions

None blocking. Real Turnstile keys for production, the sign-up allowlist removal, and the Google callback URIs for the custom domains are owner launch steps recorded in the runbook, due with C13 — not C11 deliverables.

### Amendment (2026-11-28, learned on the first staging deploy)

`AUTH_LIMITER.namespace_id` must be a string containing a positive integer: the Cloudflare versions API rejected the deploy with "binding AUTH_LIMITER of type ratelimit must have valid namespace_id [code: 10021]" when it carried the descriptive string `auth-limiter` (Miniflare had accepted it, so local verification could not catch this). Fixed per the rate-limiting binding docs — staging/top level `1001`, production `1002` (bindings sharing a `namespace_id` on one account share counters per key per location, and the two environments must not) — with the constraint recorded in design decision context and both wrangler configs.
