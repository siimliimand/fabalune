## Why

The roadmap's stop/continue gates are decided by numbers only first-party measurement can produce: G1 needs ≥ 50% tale completion and ≥ 30% chapter-2 progression after four weeks of data; G2 needs checkout conversion and the paying share. C10 is next per plan §10 (depends on C07, complete; 3 days), and it is the sole implementing change for `listening-analytics`, which it also completes. The player already fires play/pause/timeupdate/ended, the privacy rules are pinned, and the pipeline's cost ledger holds the production side of payback — nothing records listening yet.

## What Changes

- **Player-side tracker** (pure module + Player.tsx wiring): session-scoped events — start, 25/50/75% reached, completed, seconds-listened deltas — batched and flushed with `navigator.sendBeacon` to the new `/api/listen`; reporting failures never touch playback; the autoplay handoff starts each episode's tracking fresh.
- **`/api/listen`**: an insert-only endpoint — zod-shaped, ≤ 20 events per batch; anonymous events carry only a per-page-load random session id; the signed-in user id is attached server-side from the session, never from the client.
- **Storage and retention (migration 0004, additive)**: `listen_events`, `listen_rollups` (daily per episode and language), `listen_user_days` (signed-in daily), `language_revenue`. Raw events are deleted after a fixed 35-day retention; aggregates persist.
- **Nightly rollup**: the plan §7.8 custom `worker.ts` Worker entry is introduced — fetch passthrough plus a `scheduled` handler on a 03:00 UTC cron trigger; the idempotent rollup recomputes the last 3 days, then prunes retention. The same SQL plans are executable through the pipeline's D1 REST client, giving `pnpm metrics rollup` a manual path for verification and backfills.
- **Gate and payback reports**: `pnpm metrics gates|payback` — tale completion, chapter-2 progression, checkout starts per paywall view (zeros until C14/C15 emit those events), paying share of monthly listeners, and per-language production cost against recorded net revenue; revenue is owner-recorded monthly until billing attribution exists.

## Capabilities

- `listening-analytics`: **ADDED** "Revenue attribution recording" — the payback report needs a monthly net-revenue record per language, owner-entered until billing provides automatic attribution. The six baseline requirements are implemented unchanged, so they need no deltas. With this change the capability is complete per §9.2.

## Impact

- Code: migration 0004 (additive), tracker + endpoint + rollup + metrics modules, the custom Worker entry with a cron trigger, Player.tsx wiring, one package script; tests at all three levels. No new dependencies.
- Behaviour: the client bundle grows by the tracker (bundle budget re-checked); each environment gains one nightly D1 job.
- Owner track: runbook analytics section (reading the gates, recording revenue, Cloudflare Web Analytics setup).
- Untouched: checkout and paywall-view emission (C14/C15 wire them; the queries report zeros today), admin dashboards (C19/C20), Workflows (C21).
