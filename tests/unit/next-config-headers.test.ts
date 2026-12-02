import { describe, expect, it, vi } from "vitest";

// next.config.ts calls initOpenNextCloudflareForDev() and wraps the config in
// the next-intl plugin at import time; neither is wanted in a unit test.
vi.mock("@opennextjs/cloudflare", () => ({ initOpenNextCloudflareForDev: () => {} }));
vi.mock("next-intl/plugin", () => ({ default: () => (config: unknown) => config }));

const { default: config } = (await import("../../next.config")) as {
	default: {
		poweredByHeader?: boolean;
		headers: () => Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
	};
};

describe("next.config.ts", () => {
	it("does not advertise the framework (poweredByHeader off)", () => {
		expect(config.poweredByHeader).toBe(false);
	});

	it("sends Cross-Origin-Opener-Policy: same-origin on every route", () => {
		const global = config.headers().find((rule) => rule.source === "/:path*");
		expect(global).toBeDefined();
		expect(global?.headers).toContainEqual({
			key: "Cross-Origin-Opener-Policy",
			value: "same-origin",
		});
	});

	it("keeps the other always-on security headers", () => {
		const keys = config
			.headers()
			.find((rule) => rule.source === "/:path*")
			?.headers.map((h) => h.key);
		expect(keys).toEqual(
			expect.arrayContaining([
				"Strict-Transport-Security",
				"X-Content-Type-Options",
				"Referrer-Policy",
				"Permissions-Policy",
				"Content-Security-Policy",
			]),
		);
	});
});
