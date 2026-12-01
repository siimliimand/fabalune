/**
 * Nightly purge of expired `verification` rows (harden-review-findings task
 * 2.5). better-auth deletes a magic-link row only when the link is used;
 * unused links (and OAuth state rows) stay forever, each carrying the
 * address as typed. The 03:00 cron branch (worker.ts) calls this after the
 * listen rollup, under its own heartbeat.
 *
 * Over the RAW D1 binding: the scheduled handler runs outside any request
 * context. `expires_at` is a `timestamp_ms` integer column (better-auth's
 * drizzle schema, src/db/schema/auth.ts).
 */

/** The job name the purge's heartbeat row carries (cron_heartbeats.job). */
export const VERIFICATION_PURGE_JOB = "verification-purge";

/** Delete every verification row that expired before `nowMs`; returns the count. */
export async function purgeExpiredVerifications(
	db: D1Database,
	nowMs: number = Date.now(),
): Promise<number> {
	const result = await db
		.prepare("DELETE FROM verification WHERE expires_at < ?")
		.bind(nowMs)
		.run();
	return result.meta.changes ?? 0;
}
