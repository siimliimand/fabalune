/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { checkHealth, findStaleJobs } from "../../src/lib/health";
import { HEARTBEAT_JOBS, readJobHeartbeats, recordHeartbeat } from "../../src/lib/jobs/heartbeat";

const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const NOW = Date.parse("2026-12-02T12:00:00Z");
const HOUR = 3_600_000;

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
});

describe("health staleness over the real cron_heartbeats table", () => {
	it("a never-run database has no heartbeats and is healthy", async () => {
		expect(await readJobHeartbeats(env.DB)).toEqual([]);
	});

	it("reads the last ok and last run per job, and flags only the stale one", async () => {
		await recordHeartbeat(env.DB, HEARTBEAT_JOBS.rollup, "ok", NOW - HOUR);
		// backup: ok 3 days ago, then failed an hour ago -> last OK is stale
		await recordHeartbeat(env.DB, HEARTBEAT_JOBS.backup, "ok", NOW - 72 * HOUR);
		await recordHeartbeat(env.DB, HEARTBEAT_JOBS.backup, "failed", NOW - HOUR);

		const rows = await readJobHeartbeats(env.DB);
		expect(rows.find((r) => r.job === HEARTBEAT_JOBS.backup)).toEqual({
			job: HEARTBEAT_JOBS.backup,
			lastOkAt: NOW - 72 * HOUR,
			lastRunAt: NOW - HOUR,
		});
		expect(findStaleJobs(rows, NOW)).toEqual([HEARTBEAT_JOBS.backup]);

		const health = await checkHealth({
			dbPing: async () => {
				await env.DB.prepare("SELECT 1").run();
			},
			getBuildVersion: () => "t",
			readHeartbeats: () => readJobHeartbeats(env.DB),
			now: () => NOW,
		});
		expect(health.ok).toBe(false);
		expect(health.staleJobs).toEqual([HEARTBEAT_JOBS.backup]);
	});
});
