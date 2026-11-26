import { defineConfig } from "drizzle-kit";

// Migrations are generated into ./drizzle because `wrangler d1 migrations` consumes
// that directory (migrations_dir "drizzle" in wrangler.jsonc) and applies them with
// `wrangler d1 migrations apply fabaluna-db --env <env> --remote`.
//
// No dbCredentials: D1 uses the SQLite dialect and `drizzle-kit generate` only
// reads this schema — it never connects to a database.
export default defineConfig({
	dialect: "sqlite",
	schema: "./src/db/schema/*.ts",
	out: "./drizzle",
});
