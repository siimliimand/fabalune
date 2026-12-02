import { describe, expect, it } from "vitest";
import { checkHealth, findStaleJobs, type HealthDeps } from "../../src/lib/health";

// Pure functions with injected dependencies: fake dbPing/getBuildVersion, no
// mocking library and no database — the node project runs them unmodified.
function makeDeps(dbPing: HealthDeps["dbPing"], buildVersion = "build-123"): HealthDeps {
	return { dbPing, getBuildVersion: () => buildVersion };
}

describe("checkHealth", () => {
	it("reports healthy when the database ping resolves", async () => {
		await expect(checkHealth(makeDeps(() => Promise.resolve()))).resolves.toEqual({
			ok: true,
			buildVersion: "build-123",
			dbReachable: true,
			staleJobs: [],
		});
	});

	it("reports unhealthy when the database ping rejects", async () => {
		const deps = makeDeps(() => Promise.reject(new Error("D1 is down")));
		await expect(checkHealth(deps)).resolves.toEqual({
			ok: false,
			buildVersion: "build-123",
			dbReachable: false,
			staleJobs: [],
		});
	});

	it("never rejects, whatever dbPing does", async () => {
		// The endpoint relies on this to answer 503 with a body instead of
		// crashing: a rejection here would surface as an unhandled error.
		await expect(checkHealth(makeDeps(() => Promise.reject(new Error("boom"))))).resolves.toEqual({
			ok: false,
			buildVersion: "build-123",
			dbReachable: false,
			staleJobs: [],
		});
	});

	it("passes the build version through unchanged", async () => {
		// a real Next build id — what NEXT_BUILD_ID carries in built workers
		// (see src/app/api/health/route.ts).
		const deps = makeDeps(() => Promise.resolve(), "couXX1R8rnyDPYSnMD2SN");
		await expect(checkHealth(deps)).resolves.toMatchObject({
			buildVersion: "couXX1R8rnyDPYSnMD2SN",
		});
	});
});

describe("stale scheduled jobs", () => {
	const NOW = Date.UTC(2026, 11, 2, 12);
	const HOUR = 3_600_000;
	const heartbeat = (job: string, lastOkAt: number | null, lastRunAt = lastOkAt ?? NOW) => ({
		job,
		lastOkAt,
		lastRunAt,
	});

	it("a daily job is stale past 26 hours, fresh inside it", () => {
		expect(findStaleJobs([heartbeat("listen-rollup", NOW - 27 * HOUR)], NOW)).toEqual([
			"listen-rollup",
		]);
		expect(findStaleJobs([heartbeat("database-backup", NOW - 25 * HOUR)], NOW)).toEqual([]);
	});

	it("the weekly digest gets 8 days", () => {
		expect(findStaleJobs([heartbeat("weekly-email", NOW - 7 * 24 * HOUR)], NOW)).toEqual([]);
		expect(findStaleJobs([heartbeat("weekly-email", NOW - 9 * 24 * HOUR)], NOW)).toEqual([
			"weekly-email",
		]);
	});

	it("a job that never ran is not stale; one that only ever failed is", () => {
		expect(findStaleJobs([], NOW)).toEqual([]);
		expect(findStaleJobs([heartbeat("database-backup", null)], NOW)).toEqual(["database-backup"]);
	});

	it("ignores unknown jobs", () => {
		expect(findStaleJobs([heartbeat("mystery", NOW - 1000 * HOUR)], NOW)).toEqual([]);
	});

	it("reports degraded (not ok) and names the stale jobs", async () => {
		const result = await checkHealth({
			...makeDeps(() => Promise.resolve()),
			now: () => NOW,
			readHeartbeats: async () => [
				heartbeat("database-backup", NOW - 30 * HOUR),
				heartbeat("listen-rollup", NOW - HOUR),
			],
		});
		expect(result).toMatchObject({ ok: false, dbReachable: true, staleJobs: ["database-backup"] });
	});

	it("an unreadable heartbeat table does not fail the probe", async () => {
		const result = await checkHealth({
			...makeDeps(() => Promise.resolve()),
			readHeartbeats: () => Promise.reject(new Error("no such table")),
		});
		expect(result).toMatchObject({ ok: true, staleJobs: [] });
	});
});
