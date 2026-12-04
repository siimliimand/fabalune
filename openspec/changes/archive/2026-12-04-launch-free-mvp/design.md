## Context

- **What exists**: `next.config.ts` reads `ALLOW_INDEXING` at BUILD time — a build without the flag bakes `X-Robots-Tag: noindex, nofollow` onto every route and a disallow-all robots.txt with no sitemap line; the allow branch (everything crawlable except dev/api/sign-in/account/admin/unsubscribe, explicit AI-bot allows, per-language sitemap references) is implemented and unit-tested in `src/lib/seo/crawler-policy.ts`, waiting for exactly this change (C08 handoff). The allowlist gates BOTH sign-in paths (magic-link sender + better-auth session-creation hooks, `isAllowedEmail` fail-safe refuse-all when `AUTH_ALLOWED_EMAILS` is unset); C11 layered server-side Turnstile + the `AUTH_LIMITER` binding in front of every auth POST — production without Turnstile keys refuses every unchallenged send with 400, a useful property for sequencing. `worker.ts`'s scheduled handler discriminates two crons (`0 3 * * *` rollup, `0 15 * * 5` digest); triggers are inherited by named environments, bindings are NOT (wrangler.jsonc's notes). Existing bindings: D1, R2 (cache/public/private), IMAGES, ASSETS, limiter — no KV. Plan §5/§12: one `fabaluna-backups` R2 bucket, EU jurisdiction, for D1 exports ("added in `launch-free-mvp`"); D1 Time Travel is the point-in-time layer; no third-party error tracker; Cloudflare Web Analytics (cookieless) is the only client-side analytics. The runbook holds the C13 launch steps (real Turnstile keys, the allowlist decision, Google callback URIs) and C09's "directory submission happens WITH content, before C13 opens search indexing". Staging carries the published real title + seed; production is empty-catalog by design with isolation re-verified every deploy. The nightly cron was finally confirmed via a planted 40-day-old probe row + a scheduled check — heartbeats turn that ad-hoc evidence into a standing artifact.
- **The dependency row**: "C05–C12; 12–15 tales + 2 books published". C05–C12 are implemented and verified (C10's cron confirmation landed 2026-11-29); the content condition is owner pipeline work, unmet today (production has zero rows). Launch steps that depend on content are sequenced last.
- **Scale**: one developer, MVP traffic, a database of at most a few thousand rows for the foreseeable future.

## Goals / Non-Goals

**Goals:**

- The launch the specs anticipated: production indexable for English through the existing configuration switch; staging and every other build stay dark.
- Sign-up open but protected; the allowlist retires as a launch requirement and survives as an opt-in tool.
- The application database survivable beyond the dashboard: daily exports to the backups bucket with bounded retention.
- Scheduled jobs observable without planting probe rows; usage measurable without trackers.

**Non-Goals:**

- No paid-tier work (C14–C16), no German (C17–C18), no admin UI (C19+).
- No third-party error tracker, no paid monitoring service (plan §12 posture); the owner's free uptime monitor is runbook work.
- No backup of R2 objects: plan §12 names the private bucket's masters as the source of truth that published MP3s are rebuilt from; the export covers the D1 application database only.
- No indexing beyond English: German arrives with `launch-german` (C18).

## Decisions

### 1. The launch build: one flag in one place

`package.json`'s `deploy:prod` prefixes the build step with `ALLOW_INDEXING=true` (production deploys are owner-run from the laptop per plan §12). That is the whole flip: next.config stops baking the global `X-Robots-Tag: noindex` and robots.ts bakes the allow branch with the sitemap references. CI's staging workflow is asserted flag-free by comment + review (no automation enforces absence; risk row covers it). The production workers.dev host serves the same flag-flipped build — acceptable: canonicals point at `fabaluna.com` everywhere (C08), so any crawler-discovered duplicate canonicalizes away, and `workers_dev` stays on because the Paddle webhook destination and one Google callback URI still point there (retirement belongs to C14's live setup, not here).

### 2. Open sign-in: the allowlist becomes opt-in by secret presence

`isAllowedEmail`'s fail-safe default inverts at launch: with `AUTH_ALLOWED_EMAILS` configured the gates enforce it exactly as today (staging keeps its secret; production keeps its own until the launch deploy — nothing opens early); with the secret absent the gates allow every address. Both gates change together (the magic-link sender and the session-creation hooks) so no method diverges. The abuse posture is C11's, unchanged: Turnstile fail-closed on the two send paths (production still refuses everything until the owner provisions real keys — so sign-up cannot half-open: both owner steps land in the same launch deploy) and the per-IP rate limit on every auth POST. `NEXTJS_ENV=development` behaviour untouched (dev vars keep the list; local e2e unchanged). Guardrail: the staging sweep asserts staging still refuses a non-allowlisted address, so an accidentally unset staging secret cannot slip through silently.

### 3. Backup: a third cron branch writing JSONL to `fabaluna-backups`

Daily `0 4 * * *` UTC (off-peak, after the 03:00 rollup; cron discrimination stays a simple string compare). The Worker branch reads every user table — discovered from `sqlite_schema`, so future migrations ride along without touching this code — paginating each with LIMIT/OFFSET, and writes ONE object per run: `<env>/<utc-date>/d1.jsonl` — a meta line, then `{table, row}` per line. JSON framing sidesteps SQL-escaping bugs entirely; restore is a documented runbook procedure that replays the JSONL. Retention: keep the newest 30 date keys per env prefix, delete the rest — same-prefix list + delete only, never touching other prefixes. The `BACKUPS_BUCKET` R2 binding (bucket `fabaluna-backups`, created EU-jurisdiction) is declared top level + staging + production; both environments bind the SAME bucket under distinct prefixes (the plan's single-bucket row), so staging exercises the real path daily — its export is standing evidence the branch works. Failure → logged, never thrown (the scheduled-handler pattern); the next run proceeds. Considered and rejected: GitHub Actions running `wrangler d1 export` on a schedule — it would need new token scopes (D1 export + R2 write) on the CI credential; the Worker-side job keeps everything within existing bindings.

### 4. Heartbeats: one additive table, written by every scheduled branch

Migration `drizzle/0007_*.sql` (logical 0008, additive): `cron_heartbeats(job, day, outcome, finished_at)` with PK `(job, day)` — an upsert per run, so a rerun overwrites the day's outcome. The scheduled handler upserts `ok`/`failed` as each branch finishes (rollup, digest, backup). Observable with one documented `wrangler d1 execute` command; the heartbeats ride inside the daily export, so the export itself carries proof it ran. This generalizes the probe-and-automation pattern into permanent evidence and directly serves the G1 gate, which needs four weeks of unattended nightly rollups.

### 5. Monitoring: beacon when configured, otherwise nothing

The `[lang]` layout includes the Cloudflare Web Analytics beacon snippet only when `CLOUDFLARE_WEB_ANALYTICS_TOKEN` is present (secret per the runbook's chosen name; read at render like every binding-backed value). Cookieless by Cloudflare's design — consistent with the no-trackers posture (plan §9) — and it is the ONLY client-side analytics, ever (plan §7.8). Absent token → zero script tags (the pinned default locally and in CI). The private pages under the layout (sign-in, account, unsubscribe) get the same cookieless beacon; simpler than per-page exceptions and privacy-equivalent — recorded in the module comment. Uptime: the owner points a free external monitor at the health endpoint (runbook task, no code). No error tracker (plan §12).

### 6. Discovery submission: owner work over existing surfaces

Search Console + Bing Webmaster Tools: the owner verifies the domain (DNS TXT record on the Cloudflare zone) and submits `https://fabaluna.com/en/sitemap.xml` plus the feed `https://fabaluna.com/en/podcast.xml` — the exact URLs from the C08 handoff. Code contributes nothing: sitemaps are force-dynamic (always current), robots advertises them only in the allow branch, publish needs no sitemap invalidation. The runbook gains the checklist.

### 7. Verification and the launch sequence

- **Unit**: backup logic (table discovery list, pagination bounds, JSONL framing, key scheme, retention set), allowlist postures (open/restricted), heartbeat plan shape.
- **Workers tests**: backup executor over local D1 + R2 (the export contains every seeded table; retention prunes; failure is logged not thrown), heartbeat upserts, the sign-in endpoints in BOTH postures (secret present refuses a stranger; secret absent admits them), beacon absent without a token.
- **E2E**: existing suites unchanged locally (dev vars keep the allowlist; no analytics token locally); device matrix green.
- **Sequence**: (a) technical groundwork deploys to staging (backup + heartbeats + open-sign-in code + binding + cron) — staging stays dark and allowlisted throughout; (b) owner provisioning (bucket, production Turnstile keys, Resend domain verification + real `EMAIL_FROM`, Google callback URIs, Web Analytics token, uptime monitor); (c) owner publishes 12–15 tales + 2 books on production (the §10 dependency) with the podcast submissions + the digest real-send check; (d) the launch production deploy (flag build + secret changes); (e) launch sweep + Search Console/Bing + device checklist; (f) close-out and the G1 clock.

### 8. The production launch sweep

robots.txt serves the allow branch with per-language sitemap lines at the production origin; `X-Robots-Tag` absent on public pages; sitemap 200 with content locs; home + a tale page indexable with canonicals at the custom domain; open sign-in end to end for a NON-allowlisted address (magic link arrives via the verified domain, Turnstile widget present); free stream 302 → audio/mpeg + range 206, paid 401; account/unsubscribe still noindex; the backups bucket holds today's object after 04:00 UTC; heartbeat rows exist; staging re-check — still noindex, still allowlisted. Evidence recorded in a launch verification doc beside the other spikes.

### 9. Rollback

Recrawl stops by rebuilding without the flag (the header and disallow-all return); sign-up re-closes by re-setting `AUTH_ALLOWED_EMAILS`; code rolls back with `wrangler rollback`. The backup cron is inert if the bucket binding is missing (logged failures only); the migration and heartbeat table are additive and harmless.

## Risks / Trade-offs

- [Indexing opens on an empty or thin catalog] → the flag rides the LAUNCH deploy (sequence step d), gated on the content precondition; the crawl budget lands on a real site.
- [Staging's allowlist secret is accidentally unset] → staging sign-up would open silently; the sweep asserts the refusal and the runbook names the secret as staging-critical.
- [Open sign-up invites abuse] → Turnstile fail-closed + 30 POSTs/60 s per IP (C11), magic links expire in 5 minutes, the email channel is opt-in; this is the launch posture the plan names.
- [Backup export loads D1] → off-peak hour, tiny database, paginated reads; a failed export is log-only and Time Travel covers point-in-time recovery regardless.
- [Exports drift from the schema] → table discovery reads `sqlite_schema`, so new tables ride along; a schema-destroying incident can still be rebuilt from JSONL.
- [One bucket for both environments] → env-prefixed keys; the bucket is private with no public access (the private bucket's posture); EU jurisdiction per plan §5.
- [The beacon is a third-party script] → Cloudflare's own cookieless beacon, the plan's chosen analytics; it loads only when the owner configures the token, and it is the only client-side script of its kind permitted.
- [The flag set on a staging build by mistake] → nothing enforces absence; the workflow stays flag-free by review, and the launch sweep's staging re-check would expose it.

## Migration Plan

1. Local: migration 0007 applied; unit + workers + e2e green; `pnpm check` green.
2. CI staging deploy (backup cron + binding live); the staging items of the sweep (backup object + heartbeats after 04:00 UTC, posture unchanged).
3. Owner provisioning + content publishing (the long pole; no code).
4. Manual production launch deploy (`deploy:prod` with the flag); the launch sweep; Search Console/Bing; device checklist.
5. Rollback per decision 9.

## Open Questions

None blocking. The production allowlist's final shape (a launch list vs fully open) is the owner decision the runbook already frames; what this change implements is fully open with protections on, enforced only when a list is configured.
