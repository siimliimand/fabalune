import { utcDay } from "../analytics/rollup";

/**
 * Scheduled-job heartbeats (launch-free-mvp design decision 4): one upsert
 * per scheduled job run, written by the custom Worker entry's scheduled
 * handler as each branch finishes. One row per job and UTC day — the
 * standing, queryable evidence that the nightly rollup, the weekly digest
 * and the database backup actually ran. This generalizes the planted-probe
 * check that first confirmed the rollup cron into permanent infrastructure.
 *
 * The day key is the UTC calendar day of the FINISH time (`utcDay`, the
 * analytics tables' convention), so `SELECT * FROM cron_heartbeats ORDER BY
 * day DESC` reads newest-first; a rerun overwrites the day's row, so the row
 * always carries the latest attempt's outcome.
 */

/** The job vocabulary every scheduled branch writes (schema doc mirrors this). */
export const HEARTBEAT_JOBS = {
	rollup: "listen-rollup",
	weeklyEmail: "weekly-email",
	backup: "database-backup",
} as const;

export type HeartbeatOutcome = "ok" | "failed";

/** The row a heartbeat upsert carries. Pure: pinned without bindings. */
export type HeartbeatRow = {
	job: string;
	day: string;
	outcome: HeartbeatOutcome;
	finishedAt: number;
};

export function heartbeatRow(job: string, outcome: HeartbeatOutcome, nowMs: number): HeartbeatRow {
	return { job, day: utcDay(nowMs), outcome, finishedAt: nowMs };
}

/**
 * The upsert: insert the run, or overwrite today's row for the same job.
 * `excluded` references the attempted values, so a rerun replaces both the
 * outcome and the finish time.
 */
const UPSERT_SQL =
	"INSERT INTO cron_heartbeats (job, day, outcome, finished_at) VALUES (?, ?, ?, ?) " +
	"ON CONFLICT (job, day) DO UPDATE SET outcome = excluded.outcome, finished_at = excluded.finished_at";

/** Write one heartbeat over the raw D1 binding (the scheduled handler's pattern). */
export async function recordHeartbeat(
	db: D1Database,
	job: string,
	outcome: HeartbeatOutcome,
	nowMs: number = Date.now(),
): Promise<void> {
	const row = heartbeatRow(job, outcome, nowMs);
	await db.prepare(UPSERT_SQL).bind(row.job, row.day, row.outcome, row.finishedAt).run();
}

/**
 * Run one scheduled branch under the heartbeat contract (worker.ts calls
 * this for every cron): the branch's failure is LOGGED, never thrown (the
 * scheduled-handler pattern — a cron error only marks the invocation failed
 * in the dashboard), the heartbeat records the outcome, and even a failed
 * heartbeat write stays logged-not-thrown. The NEXT scheduled run always
 * proceeds. Branches may return a summary (e.g. the backup's BackupSummary)
 * — only success/failure matters to the heartbeat.
 *
 * `clock` is read AFTER the branch settles, so `finished_at` (and the day
 * key) is the real finish time, not the start (harden-review-findings 1.5).
 * Injectable for tests.
 */
export async function runGuarded(
	db: D1Database,
	job: string,
	run: () => Promise<unknown>,
	clock: () => number = Date.now,
): Promise<void> {
	let outcome: HeartbeatOutcome = "ok";
	try {
		await run();
	} catch (error) {
		outcome = "failed";
		console.error(`[${job}] failed:`, error instanceof Error ? error.message : error);
	}
	try {
		await recordHeartbeat(db, job, outcome, clock());
	} catch (error) {
		console.error(
			`[${job}] heartbeat write failed:`,
			error instanceof Error ? error.message : error,
		);
	}
}

/**
 * Per job: the finish time of the last successful run and of the last run of
 * any outcome (the health probe's staleness input, src/lib/health.ts). Jobs
 * that never ran have no row and so are absent.
 */
export async function readJobHeartbeats(
	db: D1Database,
): Promise<Array<{ job: string; lastOkAt: number | null; lastRunAt: number }>> {
	const { results } = await db
		.prepare(
			"SELECT job, MAX(CASE WHEN outcome = 'ok' THEN finished_at END) AS last_ok_at, " +
				"MAX(finished_at) AS last_run_at FROM cron_heartbeats GROUP BY job",
		)
		.all<{ job: string; last_ok_at: number | null; last_run_at: number }>();
	return results.map((row) => ({
		job: row.job,
		lastOkAt: row.last_ok_at,
		lastRunAt: row.last_run_at,
	}));
}
