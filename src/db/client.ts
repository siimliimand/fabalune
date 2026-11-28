import { getCloudflareContext } from "@opennextjs/cloudflare";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

/**
 * Build a Drizzle instance over the given D1 binding. Instances are created per
 * request — the binding exists only inside a request context, so there is no
 * global client (see design decision 9).
 *
 * Exported (add-listen-tracking task 1.3) so non-request contexts can build
 * their own instance from a binding they already hold: the scheduled handler
 * of the custom Worker entry runs outside any request, so `getDb()`'s
 * `getCloudflareContext` is unavailable there and the cron passes `env.DB` in
 * directly. Prefer `getDb()`/`getDbAsync()` in request contexts.
 */
export function createDb(d1: D1Database) {
	return drizzle(d1, { schema });
}

export type Db = ReturnType<typeof createDb>;

/**
 * Synchronous access to the database for the current request.
 *
 * Valid only where the request context is on the stack: route handlers and
 * dynamic rendering. Throws outside a request context (never valid at module
 * scope or inside static rendering).
 */
export function getDb(): Db {
	return createDb(getCloudflareContext().env.DB);
}

/**
 * Asynchronous access to the database without the request context on the stack.
 *
 * Valid in cached and ISR contexts, where only
 * `getCloudflareContext({ async: true })` works. Still one instance per call,
 * not a global.
 */
export async function getDbAsync(): Promise<Db> {
	const { env } = await getCloudflareContext({ async: true });
	return createDb(env.DB);
}
