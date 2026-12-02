import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
	// Parsed contents of ./drizzle, exposed to the Workers runtime project as a
	// test-only JSON binding so tests can apply all migrations to a throwaway
	// D1 database (see tests/workers/migrations.test.ts and the plugin's D1
	// recipe: developers.cloudflare.com/workers/testing/vitest-integration/recipes/).
	const migrations = await readD1Migrations(path.join(import.meta.dirname, "drizzle"));

	return {
		test: {
			projects: [
				{
					// `@/…` as in the app, so a unit test can render a component that
					// uses it (tests/unit/catalog-size.test.ts).
					resolve: { alias: { "@": path.join(import.meta.dirname, "src") } },
					test: {
						name: "unit",
						include: ["tests/unit/**/*.test.ts"],
						environment: "node",
					},
				},
				{
					// `@/…` as in the app, so a Workers test can import a route
					// handler (tests/workers/webhook-route.test.ts).
					resolve: { alias: { "@": path.join(import.meta.dirname, "src") } },
					plugins: [
						cloudflareTest({
							wrangler: { configPath: "./tests/workers/wrangler.jsonc" },
							miniflare: {
								// Test-only JSON binding carrying the parsed migrations.
								bindings: { TEST_MIGRATIONS: migrations },
							},
						}),
					],
					test: {
						name: "workers",
						include: ["tests/workers/**/*.test.ts"],
					},
				},
			],
		},
	};
});
