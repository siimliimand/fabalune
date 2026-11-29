## Context

- **What exists**: C11 left `email_preferences(user_id PK, weekly_opt_in, updated_at)` created and unused, with the deletion wipe already clearing it. The magic-link sender (`src/lib/auth/magic-link.ts`) is the house pattern for Resend: plain `fetch`, `RESEND_API_KEY` + `EMAIL_FROM` secrets, `NEXTJS_ENV=development` logs instead of sending, missing configuration fails loudly. C10 built the custom Worker entry (`worker.ts`) whose `scheduled` handler runs the nightly rollup; `triggers.crons` is a top-level array inherited by named environments (wrangler.jsonc's verified inheritance notes), so a second cron line needs no per-environment restatement. The feed query (`listFeedItems`) shows the published-only + `visibleInMarket` listing discipline; its date semantic `reviewedAt ?? createdAt` is what "a story exists publicly" means. The account page is `force-dynamic`, noindex, server-side session read, with client sections (the deletion section is the toggle-component precedent). C11 learned: a statically-rendered `[lang]` route must not read `searchParams` — anything with query parameters is dynamic.
- **The baseline**: "Opt-in email" (accounts) — weekly email only to opted-in users, every such email carries a one-step unsubscribe link; scenarios pin non-opted-in silence and the unsubscribe's permanence. The ADDED "Weekly digest" pins the semantics the baseline leaves open: at most one email per user per run, new-since-last-digest selection, silence over an empty week.
- **Scale and posture**: English is the only enabled language; volumes are tiny at MVP. Accounts are for adults, no trackers (plan §9) — so no tracking pixels or click-tracking in the digest, plain links only.
- **No new secrets**: `RESEND_API_KEY`, `EMAIL_FROM` and `BETTER_AUTH_SECRET` are provisioned where sign-in works (staging, production). The unsubscribe token needs a signing key; a dedicated `EMAIL_UNSUBSCRIBE_SECRET` would add provisioning steps for marginal benefit.

## Goals / Non-Goals

**Goals:**

- `accounts` complete: opt-in UI, the weekly send, one-step unsubscribe — the baseline verified end to end plus the ADDED digest semantics.
- Zero new secrets, zero new dependencies; the sender, cron and script patterns extend what exists.
- Privacy exact: opt-in default off, no email without it, no tracking in emails, deletion already wipes preferences.

**Non-Goals:**

- No per-user locale or per-user language choice (one digest language = the story language; new markets bring their own when enabled).
- No favorites-based or behavioral personalization — the digest features new stories.
- No HTML email framework or template engine — the magic-link mail's plain-HTML approach scales to one short digest.
- No checkout/paid links in the email (C14), no admin send-UI (C19), no marketing campaigns or sequences (a single recurring digest only).

## Decisions

### 1. Opt-in lives on the account page; re-opt-in restarts the window

A client `EmailPreferencesSection` on `/{lang}/account` renders the current `weekly_opt_in` (server-read — the page is already dynamic) with a checkbox that POSTs `/api/email-preferences {weeklyOptIn}` (session-gated 401, zod-bounded, upsert with server `updated_at`). Flipping **off → on clears `last_emailed_at`**: a returning user's next digest covers what is new since they re-opted-in, not everything since their last email months ago. Default is off (the baseline's premise; the column already defaults false).

### 2. Unsubscribe: HMAC-signed link, no login, no confirm step

The spec's scenario says following the link stops the sends — so the GET link unsubscribes directly, rendering a confirmation page (one step). Token = `base64url(userId) + "." + base64url(HMAC-SHA256(userId, key))`, key = `EMAIL_UNSUBSCRIBE_SECRET ?? BETTER_AUTH_SECRET` (domain-separated info string), verified with a constant-time compare. No expiry: a link that expires is a compliance problem, and the token's only power is turning email **off** — recoverable in one click on the account page, so bearer-link risk is bounded. Secret rotation invalidates old links; the page's invalid-token state says to sign in and manage preferences on the account page. The route handles GET (flip + confirm) and POST (RFC 8058 one-click from mailbox clients, 200 empty); the page is `force-dynamic` + noindex (the C11 searchParams lesson) and the digest's `List-Unsubscribe` headers carry the same URL (`List-Unsubscribe-Post: List-Unsubscribe=One-Click`).

### 3. Digest selection: new-since-last-email, tales and books, cap three

Window start = `COALESCE(last_emailed_at, email_preferences.updated_at)` — since we last told them, or since they asked us to. Selection = published stories (both levels, `visibleInMarket`, the listing discipline) of the digest language with `COALESCE(reviewed_at, created_at)` in the window, newest first, capped at 3 — the feed's date semantic. Tales **and** books: a new book is the week's biggest news; the podcast feed's tales-only rule is podcast-episode semantics, not digest semantics. Nothing in the window → no email and `last_emailed_at` untouched, so the next run's window still reaches back. Query `listNewStories` lands in `src/db/queries/email.ts` beside preference helpers (`listOptedInUsers` joining the auth user for the address, `stampEmailed`).

### 4. Sending: pure content, injectable sender, loud config failure

`src/lib/email/`: `unsubscribe-token.ts` (pure sign/verify over WebCrypto), `weekly.ts` (pure: recipients × stories → per-user message fields — subject, html, text, headers — with the AI-narration disclosure line and the unsubscribe link in every footer), `resend.ts` (the magic-link sender's discipline: injectable `fetch`, dev logs, `Bearer` auth) and `runWeeklyEmail(env)` — the orchestrator the cron and the script both call: per language, list opted-in users, select new stories, skip empty, send sequentially (Resend rate limits; MVP volumes make the batch endpoint unnecessary — noted for scale), stamp `last_emailed_at` after each send. Missing `RESEND_API_KEY`/`EMAIL_FROM` outside development aborts the run **before** any send with a loud logged error (partial-digest risk over silent misconfiguration); cron failures are logged, never thrown (the C10 scheduled-handler pattern). No tracking pixels, no click-tracking.

### 5. Cron: second trigger, discriminated by expression

`triggers.crons` gains `"0 15 * * 5"` (Friday 15:00 UTC — ahead of the weekend listening peak) beside the rollup's `"0 3 * * *"`; `worker.ts`'s scheduled handler branches on `controller.cron`. Triggers are inherited by named environments, so this is one top-level line; rollback is deleting it.

### 6. Verification and the owner script

- **Unit**: token roundtrip/tamper/wrong-key; digest content builders (cap, ordering, links, footer disclosure + unsubscribe, headers present); selection edge cases in the pure query-input sense.
- **Workers tests** (binding + session fixtures): opt-in endpoint (401, upsert, off→on clears `last_emailed_at`), unsubscribe route (flip, idempotent, invalid token refused, POST one-click), `runWeeklyEmail` with a fake fetch (only opted-in users, correct window, stamping only on send, empty week no-op).
- **E2E**: the account toggle persists across reload; the unsubscribe link (token minted by importing the pure token module) flips the preference signed-out and the account page shows it off; the deletion spec's existing wipe assertion already covers `email_preferences`.
- **Script**: `scripts/email.ts` → `pnpm email weekly --env staging [--dry-run] [--lang en]` and `pnpm email unsubscribe-url --env staging --user <id>` over the pipeline config + D1 REST — the metrics-script pattern (same code path as the cron, real REST) for dry-runs, link minting and manual runs.

### 7. Storage and numbering

Migration `drizzle/0006_*.sql` (additive): `email_preferences.last_emailed_at` (integer ms, null). The plan §6 migration table stopped tracking per-change file numbers (C09–C11 have no rows); this change records its real file number here, as C11 did, and touches no other table.

### 8. Email language and strings

The digest's content strings live in `src/lib/email/weekly.ts` in English — the digest is per language, English is the only enabled one, and per-language templates arrive with the markets that need them. Site UI strings go through the message namespaces: `account` gains the email section, a new `unsubscribe` namespace covers the confirmation page.

### 9. Staging sweep, production deploy, the C10 caveat

CI deploys staging (migration + cron line); the sweep runs the dry-run (correct recipients or a correct empty list), drives the opt-in toggle, mints and follows an unsubscribe link (flag flips, second dry-run drops the user), checks the robots line — **and runs no manual `pnpm metrics rollup`** until the C10 cron-probe automation has fired (checked 2026-11-29 03:40 UTC; the probe is deletable by any rollup run). A real send into a mailbox the owner controls is an owner runbook step, not a sweep step. Production deploys after: migration + cron live, `email_preferences` empty, health/noindex/isolation posture re-verified, magic-link sign-in unaffected.

## Risks / Trade-offs

- [Digests land in spam] → Resend's domain is already verified and warm from magic links; the same from-address, one-click headers and an honest footer help; the owner's first real send confirms placement before launch.
- [The unsubscribe link is a bearer credential] → it can only turn email off; the effect is one click to undo on the account page; HTTPS in transit; no expiry by design (decision 2).
- [A crashed run re-sends the digest] → `last_emailed_at` stamps after each user's send, so a mid-run crash re-emails only the unsent tail — bounded, accepted at MVP volume.
- [Selection misses a story] → the window uses the feed's public-existence semantic (`reviewedAt ?? createdAt`), the same value every listing and the sitemap already trust; a story reviewed after the run simply features next week.
- [Resend outage on Friday] → the run logs and aborts before sending; `last_emailed_at` never moved, so the next run's window covers the gap.
- [Token key rotation orphans old links] → the invalid-token state routes users to the account page, where the same toggle lives.

## Migration Plan

1. Local: migration 0006 applied; unit + workers suites green; e2e green; `pnpm check` green.
2. CI staging deploy (migration + cron); sweep per decision 9 — dry-run, toggle, unsubscribe link, robots; no manual rollup until the C10 probe check has fired.
3. Manual production deploy: migration + cron live; tables empty; posture re-verified.
4. Rollback: remove the cron line and redeploy; the additive column is inert and the opt-in endpoint simply has no future sender until re-enabled.

## Open Questions

None blocking. The digest's real-send placement check and any Gmail one-click verification are owner runbook steps after the staging sweep.
