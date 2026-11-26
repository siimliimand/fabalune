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
 * - `ok`: overall status; healthy only when the database is reachable.
 */
export type HealthResult = {
	ok: boolean;
	buildVersion: string;
	dbReachable: boolean;
};

/** Dependencies of `checkHealth`, injected by the route adapter. */
export type HealthDeps = {
	/**
	 * Performs one database round-trip. A rejection (any thrown/rejected
	 * value) is interpreted as "database unreachable".
	 */
	dbPing: () => Promise<void>;
	/** Returns the build version of the currently deployed build. */
	getBuildVersion: () => string;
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
	return {
		ok: dbReachable,
		buildVersion: deps.getBuildVersion(),
		dbReachable,
	};
}
