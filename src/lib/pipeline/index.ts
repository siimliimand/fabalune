/**
 * Pure pipeline logic shared by the laptop CLI (`pipeline/`), the unit tests
 * and — later — the admin UI (C19/C20) and the Workflows move (C21).
 *
 * Nothing here touches node APIs, the network, ffmpeg or a provider SDK:
 * those belong to `pipeline/` (io/, providers/, steps/). The import direction
 * is one-way (pipeline/README.md): `pipeline/` imports `src/lib/pipeline/*`;
 * nothing under `src/` imports `pipeline/`.
 *
 * Modules:
 * - `script.ts`        — the speaker-script schema and its checks
 * - `similarity.ts`    — the fresh-retellings similarity gate
 * - `placement.ts`     — free/paid bucket placement
 * - `cost.ts`          — micro-dollar cost math and the batch limit
 * - `pricing.ts`       — the provider × model rate table (owner-updatable)
 * - `status-ladder.ts` — the ordered step ladder and blocker types
 */
