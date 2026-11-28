## Why

The weekly email is the product's owned channel (site plan §5: "email is the only owned channel"; Free MVP row includes it), and `accounts`' "Opt-in email" requirement is the last unimplemented behaviour of the capability — the C11 amendment assigns it to this change. C11 created the `email_preferences` table deliberately unused; nothing user-facing exists: no opt-in UI, no sending, no unsubscribe. C12 is next per plan §10 (depends on C11, complete; 2 days).

## What Changes

- **Opt-in on the account page** (default off — the baseline's premise): an email-preferences section whose toggle POSTs `/api/email-preferences`. Re-opting-in restarts the digest window, so a returning user gets what is new since they came back, not a backlog.
- **Weekly digest send**: a second cron (Friday 15:00 UTC) delivered through the existing custom Worker entry's `scheduled` handler, discriminated by the cron expression. Each run features the stories newly published since each opted-in user's last digest (or since they opted in) — up to three, tales and books, newest first, published-only and market-visible like every listing. Nothing new → no email.
- **One-step unsubscribe**: the link in every digest carries an HMAC-signed token and works without a session — following it turns the preference off and confirms; RFC 8058 `List-Unsubscribe`/`List-Unsubscribe-Post` headers let mailbox one-click buttons do the same via POST.
- **Storage** (migration, additive): `email_preferences.last_emailed_at` — stamped only when an email actually goes out, so a failed run never silently skips content.
- **Sending through Resend** with the existing magic-link credentials (plain `fetch`, injectable, dev logs instead of sending — the established sender pattern). No tracking pixels, no click tracking (privacy posture, plan §9).
- **Owner/verification tooling**: `pnpm email weekly --env staging [--dry-run]` and `pnpm email unsubscribe-url` — the metrics-script pattern (same code path as the cron, real REST) for dry-run checks, link minting and manual runs.
- **Crawler policy**: `/*/unsubscribe` disallowed beside the C11 private paths (refinement — the page is token-gated and noindex).

## Capabilities

- `accounts`: implements the baseline "Opt-in email" requirement unchanged (no delta for it); **ADDED** "Weekly digest" pinning the digest semantics the baseline leaves open — at most one email per user per weekly run featuring the new stories, and silence over an empty week. On archive `accounts` completes at 10 requirements: every §9.2 row of the capability is then implemented (the C11 amendment resolves).

## Impact

- Code: migration `drizzle/0006_*.sql` (one additive column); `src/lib/email/` (token, digest content, sender/orchestrator); `/api/email-preferences`; `/{lang}/unsubscribe`; account-page section; worker.ts cron branch; `scripts/email.ts`; query layer `src/db/queries/email.ts`; crawler-policy line; account/unsubscribe message strings.
- No new dependencies and no new secrets: Resend stays plain fetch; the token reuses `BETTER_AUTH_SECRET` (or a dedicated `EMAIL_UNSUBSCRIBE_SECRET` if set); `RESEND_API_KEY`/`EMAIL_FROM` are already provisioned where magic links work.
- Bundle: one small client toggle on the account page (already dynamic, noindex) — budget re-checked.
- Owner track: runbook email section (how the cron works, manual runs, the one real-send check into a mailbox the owner controls, Gmail one-click note).
- Untouched: per-user locale personalization (arrives with new markets — the digest is per language, English today), favorites-based recommendations (the digest features new stories, not personalized picks), checkout links in email (C14), admin UI (C19).
