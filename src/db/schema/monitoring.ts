import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Scheduled-job heartbeats (launch-free-mvp design decision 4). One row per
 * scheduled job and UTC day, upserted by the custom Worker entry's scheduled
 * handler as each branch finishes — the standing evidence that the nightly
 * rollup, the weekly digest and the database backup actually ran, readable
 * with a single `wrangler d1 execute` command (the runbook names it). This
 * generalizes the probe-row-and-automation trick that confirmed the first
 * cron into permanent infrastructure.
 *
 * - `job`: the vocabulary worker.ts writes — "listen-rollup", "weekly-email",
 *   "database-backup".
 * - `outcome`: "ok" or "failed". A rerun overwrites the day's row (the
 *   upsert), so the row always carries the LATEST attempt.
 * - `day`: UTC 'YYYY-MM-DD' of the finish time (the analytics tables'
 *   convention); `finished_at`: integer Unix milliseconds (UTC).
 *
 * The heartbeats ride inside the daily database export, so each export
 * carries proof the backup itself ran. No foreign keys — same posture as the
 * other operations tables (integrity in application code).
 */
export const cronHeartbeats = sqliteTable(
	"cron_heartbeats",
	{
		job: text("job").notNull(),
		day: text("day").notNull(),
		outcome: text("outcome", { enum: ["ok", "failed"] }).notNull(),
		finishedAt: integer("finished_at").notNull(),
	},
	(table) => [primaryKey({ columns: [table.job, table.day] })],
);
