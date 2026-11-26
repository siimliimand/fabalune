import { describe, expect, it } from "vitest";
import { checkHealth, type HealthDeps } from "../../src/lib/health";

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
		});
	});

	it("reports unhealthy when the database ping rejects", async () => {
		const deps = makeDeps(() => Promise.reject(new Error("D1 is down")));
		await expect(checkHealth(deps)).resolves.toEqual({
			ok: false,
			buildVersion: "build-123",
			dbReachable: false,
		});
	});

	it("never rejects, whatever dbPing does", async () => {
		// The endpoint relies on this to answer 503 with a body instead of
		// crashing: a rejection here would surface as an unhandled error.
		await expect(checkHealth(makeDeps(() => Promise.reject(new Error("boom"))))).resolves.toEqual({
			ok: false,
			buildVersion: "build-123",
			dbReachable: false,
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
