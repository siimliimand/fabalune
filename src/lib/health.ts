/**
 * Runtime-safe helpers for the health endpoint (`GET /api/health`). Kept free
 * of Next.js and OpenNext imports so the route file stays a thin adapter and
 * these functions can be unit-tested in plain Node (same seam as
 * src/lib/revalidate.ts).
 */

/**
 * Outcome of a health check.
 *
 * - `buildVersion`: whatever the injected `getBuildVersion` returned —
 *   identifies the deployed build (may be "unknown", see the route file).
 * - `dbReachable`: whether the injected `dbPing` completed without throwing.
 * - `staleJobs`: scheduled jobs (names as in cron_heartbeats) whose last
 *   successful run is older than their allowed gap. Empty when none.
 * - `ok`: overall status; healthy only when the database is reachable and
 *   no scheduled job is stale.
 */
export type HealthResult = {
	ok: boolean;
	buildVersion: string;
	dbReachable: boolean;
	staleJobs: string[];
};

const HOUR_MS = 60 * 60 * 1000;

/**
 * How long a scheduled job may go without a successful finish before it is
 * reported stale: the daily jobs get 26 h (a day plus slack), the weekly
 * digest 8 days. Keyed by the cron_heartbeats job names
 * (src/lib/jobs/heartbeat.ts HEARTBEAT_JOBS); kept literal here so this
 * module stays import-free.
 */
export const STALE_AFTER_MS: Record<string, number> = {
	"listen-rollup": 26 * HOUR_MS,
	"database-backup": 26 * HOUR_MS,
	"weekly-email": 8 * 24 * HOUR_MS,
};

/** What the heartbeat table says about one job. */
export type JobHeartbeat = {
	job: string;
	/** Finish time (ms) of the last run that succeeded; null when none did. */
	lastOkAt: number | null;
	/** Finish time (ms) of the last run of any outcome. */
	lastRunAt: number;
};

/**
 * The jobs that are stale at `nowMs`. A job with no heartbeat row at all has
 * never run (a fresh deployment) and is NOT stale. A job that has run but
 * never succeeded is stale: its failure would otherwise stay invisible.
 */
export function findStaleJobs(heartbeats: readonly JobHeartbeat[], nowMs: number): string[] {
	const stale: string[] = [];
	for (const { job, lastOkAt } of heartbeats) {
		const allowed = STALE_AFTER_MS[job];
		if (allowed === undefined) {
			continue;
		}
		if (lastOkAt === null || nowMs - lastOkAt > allowed) {
			stale.push(job);
		}
	}
	return stale.sort();
}

/** Dependencies of `checkHealth`, injected by the route adapter. */
export type HealthDeps = {
	/**
	 * Performs one database round-trip. A rejection (any thrown/rejected
	 * value) is interpreted as "database unreachable".
	 */
	dbPing: () => Promise<void>;
	/** Returns the build version of the currently deployed build. */
	getBuildVersion: () => string;
	/**
	 * One row per job that has ever run. Optional: when absent, or when it
	 * throws, staleness is not assessed (the probe must not fail on the
	 * monitoring table itself — the database check covers reachability).
	 */
	readHeartbeats?: () => Promise<JobHeartbeat[]>;
	/** Clock, injectable for tests. */
	now?: () => number;
};

/**
 * Run a health check. A throwing `dbPing` is reported as
 * `dbReachable: false` / `ok: false` instead of propagating, so the endpoint
 * can answer 503 with a diagnostic body rather than crashing: this function
 * never rejects. `getBuildVersion` is expected not to throw (the route's
 * implementation is a plain property read with a fallback).
 */
export async function checkHealth(deps: HealthDeps): Promise<HealthResult> {
	let dbReachable = false;
	try {
		await deps.dbPing();
		dbReachable = true;
	} catch {
		// Unreachable — reported, not propagated.
	}
	let staleJobs: string[] = [];
	if (dbReachable && deps.readHeartbeats) {
		try {
			staleJobs = findStaleJobs(await deps.readHeartbeats(), (deps.now ?? Date.now)());
		} catch {
			// Heartbeat table unreadable: staleness unknown, not reported.
		}
	}
	return {
		ok: dbReachable && staleJobs.length === 0,
		buildVersion: deps.getBuildVersion(),
		dbReachable,
		staleJobs,
	};
}
