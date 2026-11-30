## 1. Foundations (schema, SQL plans, db constructor)

- [x] 1.1 Migration 0004 (additive): `listen_events`, `listen_rollups`, `listen_user_days`, `language_revenue` per design decision 3; `LISTEN_EVENT_TYPES` in the vocabulary; schema files extended; applied locally
- [x] 1.2 `src/lib/analytics/`: day/retention constants (35-day retention, 3-day recompute window) and the rollup SQL plan builders — raw parameterized `{sql, params}` statements for day recompute, user-day refresh and retention delete; unit tests pin plan shapes and constants
- [x] 1.3 `src/db/client.ts`: export the existing per-binding constructor so non-request contexts (the scheduled handler) can build a Drizzle instance from `env.DB`

## 2. Ingest and player

- [x] 2.1 `POST /api/listen`: zod schema (batch ≤ 20 events, bounded fields), user id attached server-side from the better-auth session, insert-only write, 204 on success, 400 on invalid; workers tests pin valid/invalid/oversized bodies, session attach and anonymous null
- [x] 2.2 `src/lib/player/analytics.ts`: pure tracker — per-page-load session id, milestone-once via maximum progress (seek-back never re-fires), delta-seconds accumulated only while playing, buffer with injectable `sendBeacon` and clock; unit tests pin seek-back, pause, end-of-episode and flush-on-hide behaviour
- [x] 2.3 Player.tsx wiring: tracker fed from the existing play/pause/timeupdate/ended handlers, flushes on threshold, `visibilitychange`→hidden and `pagehide`; reporting failures swallowed; `pnpm check:bundle-size` green

## 3. Rollup, cron, metrics

- [x] 3.1 Custom Worker entry: root `worker.ts` (fetch passthrough + `scheduled` → rollup over `env.DB` via the new constructor, `@ts-expect-error` on the build-artifact import); `wrangler.jsonc` `main` switch + `triggers.crons` `0 3 * * *`; typecheck and `pnpm preview` verified
- [x] 3.2 Rollup executor over the binding (`db.batch`) + workers tests: join-validation drops unknown chapter ids, idempotent re-run converges, retention delete works, user-days refresh
- [x] 3.3 `src/lib/analytics/metrics.ts`: gate-metric and payback SQL plans (tale completion, chapter-2 ratio, checkout per paywall view, paying share, 7-day return, payback status) + workers tests against fixture rows
- [x] 3.4 `scripts/metrics.ts` + package script: `pnpm metrics gates --lang <l> --days <n>`, `payback`, `rollup --env <env>`, `revenue --lang <l> --month <m> --net-usd <x>` through the pipeline config loader and REST client (REST executor for the shared rollup plans)

## 4. Verification, staging, production, close-out

- [x] 4.1 `pnpm check` green; full unit + workers suites pass; bundle budget unchanged
- [x] 4.2 E2E: the Chromium gestureless-play pattern captures `/api/listen` beacons and asserts `started` + `completed` payloads; full e2e + device matrix pass
- [x] 4.3 CI staging deploy green (migration + cron); sweep: a staging play produces raw rows, `pnpm metrics rollup --env staging` aggregates them, `pnpm metrics gates --lang en` prints, pages/playback unchanged; nightly cron confirmed from the next day's data (probe `cron-probe-ancient-001` deleted by the 2026-11-29 03:00 UTC run; `listen_rollups` carries the 2026-11-28 day row)
- [x] 4.4 Manual production deploy: migration + cron live, analytics tables empty, health/noindex/isolation posture re-verified
- [x] 4.5 Runbook: analytics section — reading the gates, the monthly revenue-recording command, rollup checks and backfills, Cloudflare Web Analytics owner setup
- [x] 4.6 Close out: `openspec validate --strict` passes, all tasks checked, AGENTS.md current state updated (listening-analytics complete at 7 requirements)
