## Context

`listening-analytics` is the one capability C10 both first-implements and completes: all six baseline requirements land here, so the scope is fixed by the contract.

- **The baselines**: first-party listen events (start, 25/50/75%, completed, seconds listened — per episode and language); no tracking of anonymous listeners (no identifier persisting beyond the page session; signed-in events carry the account id); non-blocking batched reporting (a reporting failure must never interrupt audio); daily aggregates per episode and language with raw events deleted after a fixed retention period; the four gate metrics (tale completion share, chapter-1→2 progression, checkout starts per paywall view, paying share of monthly listeners — per period, per language); and the language payback report (recorded production cost against cumulative net revenue attributed to that language).
- **Plan §7.8 fixes the mechanism**: the player batches events and sends them with `navigator.sendBeacon` to `/api/listen`; anonymous events carry nothing that survives the page session; events roll up nightly "by a scheduled handler (this is when `worker.ts`, the custom Worker entry, is introduced)"; Cloudflare Web Analytics (cookieless) stays the only other analytics.
- **privacy-security binds the design**: "No persistent identifiers without consent" (device-local resume storage is the permitted exception, already built by C07); no child data; personal data in the EU (the existing D1). The listen event design must add no cookie, no localStorage value, no cross-session id.
- **The player surface exists**: Player.tsx already listens for `play`/`pause`/`timeupdate`/`ended`/`pagehide` (pagehide serves the resume store), tracks `currentTime`/`duration`, and hands off to the next free episode via `router.push` — a fresh page load, so per-episode tracking state resets naturally.
- **The identity seam exists**: the stream route reads the better-auth session server-side from request headers — the same pattern attaches user ids to listen events without trusting the client.
- **Costs are real already**: `audio_assets.cost_micros_usd` carries the pipeline's ledger (the first title's provenance is complete), so the payback report's cost side needs only a join through `chapter_i18n`. Revenue has no source until billing exists (C14+) — the delta this change ADDs records owner-entered monthly attribution.
- **The laptop→D1 seam exists**: the C05 config loader + REST client (`.env.pipeline`, parameterized statements, sequential batches — D1 REST rejects array bodies) is reusable by a metrics command; the import-direction rule (nothing in `src/` imports `pipeline/`) is intact when `scripts/` imports the pipeline's IO.
- **The scheduled-handler precedent is absent**: `wrangler.jsonc`'s `main` points at `.open-next/worker.js` and no cron triggers exist. The adapter's worker is a default export with `fetch`; a custom entry wrapping it is the documented escape hatch and needs a small typecheck workaround (the build artifact has no types and `pnpm check` runs before any build).
- **D1 binding vs REST**: inside the Worker, the binding's `batch()` is transactional; over REST it is not (C05 finding). Rollup writes must therefore be safe under both — idempotent upserts, never reliance on batch atomicity.

## Goals / Non-Goals

**Goals:**

- All six baselines implemented end to end: honest aggregates from day one, gates printable per language and period, payback per language.
- Privacy exact: anonymous events unlinkable across sessions; signed-in identity attached server-side only; raw data expires.
- The nightly path works without ops: cron deploys with the worker; the same rollup runs manually for verification and backfills.

**Non-Goals:**

- No checkout/paywall event emission — C14/C15 own the UI that fires them; the queries exist and report zeros until then.
- No admin dashboards (C19/C20), no Cloudflare Workflows move (C21), no automatic billing attribution (C14+ can add it without changing the report's shape).
- No Cloudflare Web Analytics wiring — the token and script are owner-side setup, recorded in the runbook.
- No per-user episode history (favorites/resume are C11's domain; `listen_user_days` serves aggregates, not features).

## Decisions

### 1. One event pipeline, insert-only at the edge

Player tracker → batched beacon → `/api/listen` → raw rows → nightly rollup → aggregates → metric queries. The endpoint performs zero database reads: zod shape-validation only (batch ≤ 20 events, bounded field lengths), insert, 204. Integrity comes at rollup time — rows whose `chapter_i18n_id` does not join are dropped there, so spoofed data costs insert space, never wrong aggregates. The reporting path must stay cheap enough to be fire-and-forget; per-beacon reads would make it neither.

### 2. Anonymity: session-scoped randomness, server-side identity

Each page load generates a `crypto.randomUUID()` held in memory only. Raw rows carry it — the baseline forbids identifiers persisting beyond the page session, and this one cannot: never stored client-side, never reused, and raw rows expire at retention, so two days' events cannot be linked (the spec's scenario). The signed-in user id is attached server-side from the session cookie, in the route — never accepted from the client body, so events cannot be attributed to another account. No cookie, no localStorage, no IP storage.

### 3. Schema (migration 0004, additive) and retention

- `listen_events`: id ULID, `session_id`, `user_id` NULL, `chapter_i18n_id`, `type` (`LISTEN_EVENT_TYPES` vocabulary: `started`, `pct25`, `pct50`, `pct75`, `completed`, `paywall_view`, `checkout_started`), `seconds` (delta since the session's previous event), `at` (server receive time, integer ms UTC). Index on `at` for rollup scans.
- `listen_rollups`: PK (`day`, `chapter_i18n_id`), `day` as `'YYYY-MM-DD'` UTC; story/chapter/lang denormalized so rows stand alone after raw deletion; `starts`, `completions`, `seconds`, `paywall_views`, `checkout_starts`.
- `listen_user_days`: PK (`day`, `user_id`, `lang`), `starts`, `seconds` — signed-in listeners only; feeds the distinct-listener, return and paying-share metrics.
- `language_revenue`: PK (`month`, `lang`), `net_micros`, `source` (`owner` until billing), `note`.

Retention: the nightly job deletes raw events older than 35 days — a month of debugging margin past the rollup window; aggregates persist.

### 4. Nightly rollup: recompute-forward, idempotent

Cron `0 3 * * *` UTC — after the evening listening peak, before any content work. Each run recomputes the last 3 days' rollups and user-days from raw events (upserts keyed by primary key: re-running converges, late pagehide beacons and midnight-boundary stragglers are caught by the window), then deletes raw events past retention. The rollup algorithm is a shared module of parameterized SQL plans (raw `{sql, params}` — the pipeline REST conventions) executed either by the binding's `batch()` (scheduled handler) or sequentially by the REST client (`pnpm metrics rollup`): one SQL source, two executors, safe under both transactionality profiles.

### 5. The custom Worker entry (plan §7.8's `worker.ts`)

Root `worker.ts` imports the built `.open-next/worker.js` and default-exports `{ fetch: passthrough, scheduled: (event, env, ctx) => runRollup(db from env.DB) }`; `wrangler.jsonc` switches `main` to `./worker.ts` and gains `triggers.crons`. ~~The import carries a `@ts-expect-error`~~ **Amendment (2026-11-28, during apply):** the import carries `@ts-ignore`, not `@ts-expect-error` — a local build makes `.open-next/worker.js` resolve, which turns an unused `@ts-expect-error` into a hard TS2578 and `pnpm check` must pass both before and after a build. biome's `noTsIgnore` (which would reject it) is overridden for exactly this file in biome.json (the JsonLd.tsx override precedent). The import is `@ts-ignore` + override, verified both ways locally. Deploy ordering already holds — both deploy scripts build before `wrangler deploy` — and `opennextjs-cloudflare preview` wraps the same `main`. The scheduled handler has no request context, so it builds its Drizzle instance directly from `env.DB`; `src/db/client.ts` exposes its existing per-binding constructor for that. Rollback is one config line.

### 6. Player integration: milestones once, honest seconds, flush everywhere

`src/lib/player/analytics.ts` is pure with an injectable beacon and clock: `started` on first play; `pct25/50/75` fire when **maximum** progress crosses a threshold, so seek-backs never re-fire; seconds accumulate as `timeupdate` deltas only while playing (paused time never counts); `completed` on ended. The buffer flushes at a small size threshold, on `visibilitychange`→hidden, on `pagehide` (the listener exists for resume), and on completion. Reporting failures are swallowed — the audio never waits on them (baseline "Non-blocking reporting"). The autoplay handoff is a navigation, so the next episode starts a fresh session id and tracker; the bedtime fade and stop-after paths need no special cases. **Amendment (2026-11-28, caught by the e2e before staging):** the pages pass Player's `chapterId` = the base `chapters.id` (the C07 resume key), while listen events must carry the `chapter_i18n.id` the rollup joins — the tracker takes a separate `chapterI18nId` prop and the pages pass `chapters[n].i18n.id`; the resume contract is untouched.

### 7. Gate metrics: pinned definitions, honest approximations

- **Tale completion share** = completions ÷ starts over rollups joined to `type='tale'`, per period and language.
- **Chapter-2 progression** = starts(chapter 2) ÷ starts(chapter 1) over books. Anonymous listeners cannot be tracked across chapters, so this is a starts ratio, not distinct-listener pairing — the autoplay handoff makes chapter-2 starts follow chapter-1 sessions, which is what the gate means; the approximation is documented, the threshold is what decides G1.
- **Checkout starts per paywall view** = `checkout_starts` ÷ `paywall_views` (rollup columns; zeros until C14/C15 emit the events — `LockedPanel` is a server component, so its view beacon belongs with the paywall stage's UI work).
- **Paying share of monthly listeners** = distinct signed-in listeners (`listen_user_days`, trailing 30 days, per language) holding an active `subscriptions` row at period end.
- Bonus: the 7-day return share (site plan's engagement row) from `listen_user_days`.

### 8. Payback: real costs, owner-recorded revenue (the delta)

Production cost per language = Σ `audio_assets.cost_micros_usd` through `chapter_i18n` — the pipeline's ledger, real since the first title. Net revenue lands as `language_revenue` rows via `pnpm metrics revenue --lang en --month 2026-12 --net-usd 12.34` (REST client, `source='owner'`); the payback report shows cumulative net vs cumulative cost per language, or "no revenue recorded yet". When C14+ adds automatic attribution it writes the same table with a different `source` — the report does not change shape.

### 9. Metrics surface: a laptop command, not a dashboard

`src/lib/analytics/metrics.ts` holds the metric SQL plans; `scripts/metrics.ts` executes them through the C05 config loader and REST client — `pnpm metrics gates --lang en --days 28`, `pnpm metrics payback`, `pnpm metrics rollup --env <env>`, `pnpm metrics revenue …`. `scripts/` importing `pipeline/` keeps the plan §4 rule intact (nothing in `src/` imports `pipeline/`). Admin-UI reporting arrives with C19/C20; until then the owner reviews gates from the terminal, exactly like every other owner surface in this repo.

### 10. Verification posture

Unit: the tracker (milestone-once under seeking, pause behaviour, delta accumulation, flush points) and the metric plan builders. Workers tests: the endpoint (valid insert, invalid/oversized body → 400, session attach, anonymous null), the rollup (join-validation drops unknown ids, idempotent re-run converges, retention delete, user-day refresh), and the gate metrics against fixture rows. E2E: the Chromium gestureless-play pattern from `player.spec.ts` captures `/api/listen` requests and asserts `started` + `completed` payloads; server state stays covered by the workers tests. Staging: deploy green (migration + cron), a staging play produces raw rows, the manual rollup aggregates them, `pnpm metrics gates` prints, the nightly cron is confirmed next day from the runbook's check. Production: migration + cron live, tables empty, health/noindex/isolation posture re-verified.

## Risks / Trade-offs

- [The custom worker entry breaks preview or CI] → the entry is a thin passthrough; `pnpm preview` and a staging deploy run before merge, and rollback is one `main` line.
- [Unauthenticated write endpoint attracts abuse] → batch size and field caps bound insert cost and there is nothing to read; per-IP rate limiting belongs to C15's hardening of public endpoints (noted as follow-up).
- [Anonymous approximations mislead] → the gate definitions here say exactly what each number is; the signed-in metrics (return share, paying share) are exact.
- [Beacons lost at pagehide] → `sendBeacon` is fire-and-forget and `completed` flushes live at `ended`; worst case loses tail seconds of one session, never the gate's denominator.
- [D1 growth] → the nightly rollup plus 35-day retention bound `listen_events`; rollups are one row per episode-day.
- [Midnight-boundary events] → server receive time buckets them; the 3-day recompute window absorbs stragglers.

## Migration Plan

1. Local: migration 0004 applied; unit/worker/e2e suites green; `pnpm check` green (bundle budget re-checked with the tracker).
2. CI staging deploy green (migration + cron config); sweep: staging play → raw row, manual rollup → aggregates, `pnpm metrics gates` output, pages and playback unchanged; nightly cron confirmed next day.
3. Manual production deploy: migration + cron live; analytics tables empty; health, noindex posture and isolation re-verified.
4. Rollback: redeploy the previous Worker (flip `main`), remove the cron line; the additive tables are inert and the retention job only ran nightly.

## Open Questions

None blocking. Cloudflare Web Analytics token setup is owner-side (runbook); the cron hour is one string if 03:00 UTC proves wrong.
