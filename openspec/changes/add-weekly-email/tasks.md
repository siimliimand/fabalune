## 1. Foundations (schema, tokens, queries)

- [x] 1.1 Migration `drizzle/0006_*.sql` (additive): `email_preferences.last_emailed_at`; schema column in `accounts-data.ts`; applied locally
- [x] 1.2 `src/lib/email/unsubscribe-token.ts`: pure sign/verify (WebCrypto HMAC-SHA256, `EMAIL_UNSUBSCRIBE_SECRET ?? BETTER_AUTH_SECRET`, domain-separated info string, constant-time compare); unit tests pin roundtrip, tamper refusal and wrong-key refusal
- [x] 1.3 `src/db/queries/email.ts`: `listNewStories` (published-only both levels, `visibleInMarket`, tales and books, `COALESCE(reviewed_at, created_at)` window, newest first, cap 3) + `listOptedInUsers` (join auth user for the address) + `stampEmailed`; workers tests pin the SQL (window boundaries, cap, draft/beta excluded, market visibility)

## 2. Endpoints, sending, cron, tooling

- [x] 2.1 `POST /api/email-preferences`: session-gated (401), zod-bounded boolean, upsert with server `updated_at`, off→on clears `last_emailed_at`; workers tests pin anonymous 401, upsert and the window reset
- [x] 2.2 `/{lang}/unsubscribe` (route + page, `force-dynamic`, noindex): valid token → preference off + confirmation page (idempotent), invalid → error state pointing at the account page; POST = RFC 8058 one-click (200); workers tests pin flip/idempotence/refusal
- [x] 2.3 `src/lib/email/weekly.ts` (pure): per-user digest content (subject, html, text, `List-Unsubscribe` + `List-Unsubscribe-Post` headers, cap 3, story links, AI-narration disclosure + unsubscribe link in every footer); unit tests pin content and headers
- [x] 2.4 `src/lib/email/resend.ts` (magic-link sender discipline: injectable fetch, dev logs, Bearer auth) + `runWeeklyEmail(env)` orchestrator (per language: recipients → select → skip empty → send sequentially → stamp; loud pre-flight config failure outside development; failures logged, never thrown); workers tests over the binding with a fake fetch pin only-opted-in, window, stamping-on-send and empty-week no-op
- [x] 2.5 `worker.ts` scheduled branches on `controller.cron`; `wrangler.jsonc` `triggers.crons` gains `"0 15 * * 5"` (top level — triggers are inherited); typecheck green
- [x] 2.6 Crawler policy: `DISALLOWED_PATHS` gains `/*/unsubscribe`; unit + workers seo tests pin the list
- [x] 2.7 `scripts/email.ts`: `pnpm email weekly [--env staging|production] [--dry-run] [--lang en]` + `pnpm email unsubscribe-url` over the pipeline config + D1 REST (the metrics-script pattern); dry-run real-REST verified

## 3. UI

- [x] 3.1 Account page email section (client toggle, current value server-read as a prop, saved feedback, 401 → sign-in prompt path) + `account` namespace strings; `unsubscribe` namespace (confirmation, invalid-token) in en.json

## 4. Local verification

- [x] 4.1 E2E: the account toggle persists across reload; a minted unsubscribe link flips the preference signed-out and the account page shows it off; existing deletion assertion covers `email_preferences`; full e2e + device matrix pass
- [x] 4.2 `pnpm check` green; unit + workers suites green; bundle budget unchanged

## 5. Staging, production, runbook, close-out

- [ ] 5.1 CI staging deploy green (migration + cron); sweep: dry-run recipient list correct, opt-in toggle, unsubscribe link flips, robots disallow line, pages/feed/player unchanged — and NO manual `pnpm metrics rollup` until the C10 cron-probe automation has fired (checked 2026-11-29 03:40 UTC)
- [ ] 5.2 Manual production deploy: migration + cron live, `email_preferences` empty, magic-link sign-in unaffected, health/noindex/isolation re-verified
- [ ] 5.3 Runbook email section: architecture, manual runs and dry-runs, the owner real-send placement check, Gmail one-click note, no-new-secrets posture
- [ ] 5.4 Close out: `openspec validate --strict` passes, all tasks checked, AGENTS.md current state updated (accounts complete at 10 requirements; the C11 §9.2 amendment resolved)
