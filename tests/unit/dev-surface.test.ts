import { describe, expect, it } from "vitest";
import { devSurfaceEnabled } from "../../src/lib/auth/dev-surface";

describe("devSurfaceEnabled (/dev pages)", () => {
	it("allows development and staging only", () => {
		expect(devSurfaceEnabled({ NEXTJS_ENV: "development", DEPLOYMENT_ENV: "local" })).toBe(true);
		expect(devSurfaceEnabled({ DEPLOYMENT_ENV: "staging" })).toBe(true);
		expect(devSurfaceEnabled({ DEPLOYMENT_ENV: "production" })).toBe(false);
		expect(devSurfaceEnabled({ DEPLOYMENT_ENV: "local" })).toBe(false);
		expect(devSurfaceEnabled({})).toBe(false);
	});
});
