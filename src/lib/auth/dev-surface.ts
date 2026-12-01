/**
 * Whether the private `/dev` pages may render (harden-review-findings 2.6).
 *
 * - development (`next dev` / `opennextjs-cloudflare preview` via
 *   .dev.vars NEXTJS_ENV=development) — the e2e suites drive
 *   /dev/stream-test against the local preview;
 * - staging (DEPLOYMENT_ENV=staging) — the owner's device checklist
 *   (docs/owner-runbook.md Phase 5) plays the seed through
 *   /dev/stream-test there, and staging carries the seed;
 * - everywhere else, production included: 404.
 *
 * Pure over the env values — unit-tested in node.
 */
export function devSurfaceEnabled(env: {
	NEXTJS_ENV?: unknown;
	DEPLOYMENT_ENV?: unknown;
}): boolean {
	return env.NEXTJS_ENV === "development" || env.DEPLOYMENT_ENV === "staging";
}
