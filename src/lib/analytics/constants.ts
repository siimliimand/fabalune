/**
 * Listening-analytics constants (add-listen-tracking task 1.2, design
 * decisions 3–4). Pure values — the rollup plans, the ingest schema and the
 * tracker all read these, so the retention promise and the recompute window
 * have exactly one definition.
 */

/**
 * Raw listen events are deleted after this many days — a month of debugging
 * margin past the rollup window (design decision 3). Aggregates persist; the
 * baseline's retention promise ("raw events deleted after a fixed retention
 * period") is this number.
 */
export const RETENTION_DAYS = 35;

/**
 * The nightly rollup recomputes this many UTC days of aggregates from raw
 * events (design decision 4) — re-running converges, and pagehide beacons
 * that arrive after midnight are caught by the window.
 */
export const RECOMPUTE_DAYS = 3;

/** One day in milliseconds (UTC days are exactly this — no DST in UTC). */
export const DAY_MS = 24 * 60 * 60 * 1000;

/** Milestones the player reports, as maximum-progress fractions (contract). */
export const LISTEN_MILESTONES = [
	{ at: 0.25, type: "pct25" },
	{ at: 0.5, type: "pct50" },
	{ at: 0.75, type: "pct75" },
] as const;
