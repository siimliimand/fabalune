/**
 * The nightly rollup: one SQL source, two executors (add-listen-tracking
 * task 1.2, design decisions 1 and 4). The plans are raw parameterized
 * statements in the pipeline-REST shape — executable by the Worker binding's
 * transactional `batch()` (the scheduled handler, `runNightlyRollup`) or
 * sequentially by the pipeline's D1 REST client (`pnpm metrics rollup`) —
 * so verification and backfills run the exact statements the cron runs.
 *
 * Safety under both transactionality profiles (design decision 4): every
 * write is an upsert or a plain delete keyed on its primary key, so a
 * re-run converges; nothing relies on batch atomicity. Integrity comes from
 * the joins, not from the ingest: rows whose `chapter_i18n_id` does not
 * join through `chapter_i18n` → `chapters` → `stories` are dropped here, so
 * spoofed events cost insert space, never wrong aggregates.
 */

import { DAY_MS, RECOMPUTE_DAYS, RETENTION_DAYS } from "./constants";

/**
 * One parameterized statement. Structurally the pipeline REST client's
 * `D1Statement` (pipeline/io/d1-rest.ts) — kept defined here because nothing
 * under `src/` imports `pipeline/` (the one-way import rule). `scripts/`
 * passes these plans straight into the REST client.
 */
export type SqlPlan = {
	sql: string;
	params: ReadonlyArray<string | number | null>;
};

/** Midnight UTC of the day containing `nowMs`, in milliseconds. */
export function startOfUtcDay(nowMs: number): number {
	return Math.floor(nowMs / DAY_MS) * DAY_MS;
}

/** The UTC calendar day 'YYYY-MM-DD' containing `ms`. */
export function utcDay(ms: number): string {
	return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Day bucketing inside SQL: server receive time (`at`, ms) → UTC day text.
 * Aliases are not used in GROUP BY — the expression is repeated so the
 * statement reads the same on the binding and over REST.
 */
const DAY_EXPR = "date(e.at / 1000, 'unixepoch')";

const RECOMPUTE_DAYS_SQL = `INSERT INTO listen_rollups
	(day, chapter_i18n_id, story_id, chapter_id, lang, starts, completions, seconds, paywall_views, checkout_starts)
SELECT
	${DAY_EXPR},
	e.chapter_i18n_id,
	s.id,
	c.id,
	ci.lang,
	SUM(CASE WHEN e.type = 'started' THEN 1 ELSE 0 END),
	SUM(CASE WHEN e.type = 'completed' THEN 1 ELSE 0 END),
	SUM(e.seconds),
	SUM(CASE WHEN e.type = 'paywall_view' THEN 1 ELSE 0 END),
	SUM(CASE WHEN e.type = 'checkout_started' THEN 1 ELSE 0 END)
FROM listen_events AS e
JOIN chapter_i18n AS ci ON ci.id = e.chapter_i18n_id
JOIN chapters AS c ON c.id = ci.chapter_id
JOIN stories AS s ON s.id = c.story_id
WHERE e.at >= ?
GROUP BY ${DAY_EXPR}, e.chapter_i18n_id
ON CONFLICT(day, chapter_i18n_id) DO UPDATE SET
	starts = excluded.starts,
	completions = excluded.completions,
	seconds = excluded.seconds,
	paywall_views = excluded.paywall_views,
	checkout_starts = excluded.checkout_starts`;

const REFRESH_USER_DAYS_SQL = `INSERT INTO listen_user_days
	(day, user_id, lang, starts, seconds)
SELECT
	${DAY_EXPR},
	e.user_id,
	ci.lang,
	SUM(CASE WHEN e.type = 'started' THEN 1 ELSE 0 END),
	SUM(e.seconds)
FROM listen_events AS e
JOIN chapter_i18n AS ci ON ci.id = e.chapter_i18n_id
WHERE e.user_id IS NOT NULL AND e.at >= ?
GROUP BY ${DAY_EXPR}, e.user_id, ci.lang
ON CONFLICT(day, user_id, lang) DO UPDATE SET
	starts = excluded.starts,
	seconds = excluded.seconds`;

const DELETE_EXPIRED_SQL = "DELETE FROM listen_events WHERE at < ?";

/**
 * The three statements of one nightly run, in execution order (design
 * decision 4): recompute the 3-day rollup window, refresh user-days over the
 * same window, then prune retention. `nowMs` is injectable for tests and
 * backfills — a backfill for an earlier day passes that day's end.
 */
export function buildRollupPlans(nowMs: number): {
	readonly recomputeDays: SqlPlan;
	readonly refreshUserDays: SqlPlan;
	readonly deleteExpired: SqlPlan;
	/** All three, in execution order — the whole nightly run. */
	readonly statements: readonly [SqlPlan, SqlPlan, SqlPlan];
} {
	// Include today and the RECOMPUTE_DAYS - 1 days before it: a pagehide
	// beacon arriving after midnight still lands inside the window.
	const windowStartMs = startOfUtcDay(nowMs) - (RECOMPUTE_DAYS - 1) * DAY_MS;
	const cutoffMs = nowMs - RETENTION_DAYS * DAY_MS;
	const recomputeDays: SqlPlan = { sql: RECOMPUTE_DAYS_SQL, params: [windowStartMs] };
	const refreshUserDays: SqlPlan = { sql: REFRESH_USER_DAYS_SQL, params: [windowStartMs] };
	const deleteExpired: SqlPlan = { sql: DELETE_EXPIRED_SQL, params: [cutoffMs] };
	return {
		recomputeDays,
		refreshUserDays,
		deleteExpired,
		statements: [recomputeDays, refreshUserDays, deleteExpired],
	};
}

/**
 * The scheduled-handler executor (task 3.2): the plans run through the D1
 * binding's transactional `batch()`. The handler has no request context, so
 * the raw binding is passed in directly (see src/db/client.ts's `createDb`
 * note — no `getCloudflareContext` here).
 */
export async function runNightlyRollup(d1: D1Database, nowMs: number = Date.now()): Promise<void> {
	const { statements } = buildRollupPlans(nowMs);
	await d1.batch(statements.map((plan) => d1.prepare(plan.sql).bind(...plan.params)));
}
