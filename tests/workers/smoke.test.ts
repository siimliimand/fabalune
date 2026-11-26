import { describe, expect, it } from "vitest";

// Sample Workers-runtime test: runs inside workerd via
// @cloudflare/vitest-pool-workers with the config in tests/workers/wrangler.jsonc.
describe("Workers runtime", () => {
	it("exposes the Workers globals", () => {
		expect(typeof fetch).toBe("function");
		expect(new Response("ok").status).toBe(200);
		expect(typeof crypto.subtle).toBe("object");
	});
});
