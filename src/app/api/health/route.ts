/**
 * GET /api/health — deployment health probe.
 *
 * Answers 200 with `status: "ok"` when the database is reachable and the
 * scheduled jobs are fresh; 503 with `status: "unhealthy"` when the database
 * is down, or `status: "degraded"` plus `staleJobs` when a scheduled job
 * (rollup, backup: 26 h; weekly digest: 8 d) has no recent successful run.
 * Every response is `Cache-Control: no-store`. The body always carries the build version
 * (the genuine Next build id in built workers — see {@link getBuildVersion})
 * and the database reachability so a monitor can tell a broken deploy from a
 * broken database. The decision logic lives in src/lib/health.ts; this file
 * only wires the real dependencies (same seam as the admin revalidate route,
 * design decision 11).
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/db/client";
import { checkHealth } from "@/lib/health";
import { jsonError } from "@/lib/http/json-error";
import { readJobHeartbeats } from "@/lib/jobs/heartbeat";

/**
 * Resolve the deployed build version at runtime.
 *
 * Resolution reality, verified against @opennextjs/aws 4.2.1: the stock Next.js
 * build id is not available to application code directly — Next bakes
 * `process.env.__NEXT_BUILD_ID` in via webpack's DefinePlugin
 * (node_modules/next/dist/build/webpack-config.js), but OpenNext bundles the
 * server with esbuild and its `define` block
 * (dist/cli/build/bundle-server.js) never defines it. What OpenNext does
 * instead: its config adapter, which is bundled into every server bundle, sets
 * `process.env.NEXT_BUILD_ID = BuildId` at module init, where `BuildId` is the
 * contents of `.next/BUILD_ID` (dist/adapters/config/index.js:33; visible in
 * the compiled output at .open-next/server-functions/default/index.mjs). The
 * adapter also patches the compiled next-server's `getBuildId` and
 * `.next/BUILD_ID` manifest loads to read the same variable
 * (dist/cli/build/patches/plugins/{next-server,load-manifest}.js).
 *
 * Therefore, in order:
 * 1. `NEXT_BUILD_ID` — in every built worker the adapter has already set this
 *    to the genuine Next build id, so this branch always wins and
 *    buildVersion is the real build id (e.g. `couXX1R8rnyDPYSnMD2SN`, the
 *    contents of .open-next/server-functions/default/.next/BUILD_ID here). It
 *    only resolves elsewhere if someone overrides `NEXT_BUILD_ID` as a
 *    wrangler var.
 * 2. `__BUILD_TIMESTAMP_MS__` — the OpenNext build timestamp: defined at build
 *    time with `JSON.stringify(Date.now())`
 *    (dist/cli/build/open-next/compile-init.js) and assigned onto globalThis
 *    by the worker runtime init (dist/cli/templates/init.js `initRuntime`).
 *    Dead code in built workers (branch 1 always wins); kept as a fallback
 *    should the adapter behaviour change.
 * 3. "unknown" — only under `next dev`, where neither exists.
 */
function getBuildVersion(): string {
	const configured = process.env.NEXT_BUILD_ID;
	if (configured) {
		return configured;
	}
	const buildTimestamp = (globalThis as { __BUILD_TIMESTAMP_MS__?: string }).__BUILD_TIMESTAMP_MS__;
	return buildTimestamp ?? "unknown";
}

const NO_STORE = { "cache-control": "no-store" };

export async function GET(request: Request): Promise<Response> {
	// Sync request context is valid in route handlers (see src/db/client.ts).
	const { env } = getCloudflareContext();

	// Per-IP limit through the existing LISTEN_LIMITER binding (no new
	// config); the "health:" key prefix keeps the counter apart from the
	// beacon's. Skipped under `next dev` / when the binding is absent.
	const limiter = env.NEXTJS_ENV === "development" ? null : (env.LISTEN_LIMITER ?? null);
	if (limiter) {
		const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
		const { success } = await limiter.limit({ key: `health:${ip}` });
		if (!success) {
			return jsonError("too many requests", 429, { ...NO_STORE, "retry-after": "60" });
		}
	}

	const db = getDb();
	const result = await checkHealth({
		// Lightest possible D1 round-trip: one constant select via drizzle's
		// `run` (maps to a single `stmt.run()` on the D1 binding, with no result
		// mapping — drizzle's default NoopCache never serves it from cache).
		dbPing: async () => {
			await db.run("SELECT 1");
		},
		getBuildVersion,
		readHeartbeats: () => readJobHeartbeats(env.DB),
	});
	const status = !result.dbReachable ? "unhealthy" : result.ok ? "ok" : "degraded";
	return Response.json({ status, ...result }, { status: result.ok ? 200 : 503, headers: NO_STORE });
}
