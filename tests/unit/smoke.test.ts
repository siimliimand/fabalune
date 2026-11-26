import { describe, expect, it } from "vitest";

// Sample unit test: pure functions, plain Node environment.
describe("unit project", () => {
	it("runs in Node", () => {
		expect(process.versions.node).toBeDefined();
		expect(1 + 1).toBe(2);
	});
});
