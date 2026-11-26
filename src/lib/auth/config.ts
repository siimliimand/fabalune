import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins";

/**
 * CLI-only Better Auth configuration (design decision 9).
 *
 * This file exists so `npx auth@latest generate` can produce the Drizzle
 * schema in `src/db/schema/auth.ts` without a Workers environment:
 * the CLI only reads the adapter config and the plugin schemas, it never
 * executes a request against the database.
 *
 * The stub passed to `drizzleAdapter` is not a usable database; the real
 * per-request D1 Drizzle instance is passed by `getAuth()` at runtime.
 * The no-op `sendMagicLink` stands in for the runtime Resend sender,
 * which needs `env.RESEND_API_KEY` that the CLI does not have.
 * Social providers (Google) are configured at runtime, not here.
 */
export const auth = betterAuth({
	database: drizzleAdapter({}, { provider: "sqlite" }),
	plugins: [
		magicLink({
			sendMagicLink: async () => {},
		}),
	],
});
