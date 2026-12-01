## 1. Backup and heartbeats

- [x] 1.1 Pure backup logic in `src/lib/backup/`: table discovery over `sqlite_schema`, pagination plan, JSONL framing (meta line + `{table, row}` lines), key scheme `<env>/<utc-date>/d1.jsonl`, retention plan (newest 30 date keys per env prefix); unit tests pin framing, key scheme and retention
- [x] 1.2 Migration `drizzle/0007_*.sql` (logical 0008, additive): `cron_heartbeats(job, day, outcome, finished_at)`, PK `(job, day)`; schema table + applied locally
- [x] 1.3 Executor `runDatabaseBackup(env)` over the bindings (paginated reads → one put → prune) + the shared heartbeat upsert every scheduled branch calls; workers tests over local D1 + R2 pin the roundtrip, the retention prune and logged-not-thrown failure
- [x] 1.4 `worker.ts` third branch for `0 4 * * *` (backup) + heartbeat writes in all three branches; `wrangler.jsonc`: crons line + `BACKUPS_BUCKET` binding (top level + staging + production, bucket `fabaluna-backups`); typecheck green

## 2. Open sign-in and the launch build

- [x] 2.1 Allowlist posture: gates enforce `AUTH_ALLOWED_EMAILS` only while configured — magic-link sender + session-creation hooks together; unit + workers tests pin open and restricted postures; `.dev.vars`/e2e behaviour unchanged
- [x] 2.2 `deploy:prod` prefixes the build with `ALLOW_INDEXING=true`; staging workflow confirmed flag-free (comment); module comments claiming "absent = always" updated to the launch posture
- [x] 2.3 Web Analytics beacon in the `[lang]` layout, only while `CLOUDFLARE_WEB_ANALYTICS_TOKEN` is present; unit/e2e pin beacon-absence by default; module comment records the cookieless / no-other-trackers posture

## 3. Local verification

- [x] 3.1 `pnpm check` green; unit + workers suites green; desktop e2e + device matrix green; bundle budget re-checked
- [x] 3.2 New coverage passes: backup roundtrip + retention over local D1 + R2, heartbeats, both sign-in postures, beacon absence

## 4. Staging deploy + owner provisioning

- [x] 4.1 CI staging deploy green (backup cron + binding live); sweep: staging STILL noindex and the allowlist STILL enforced, backup object + heartbeat rows appear after the 04:00 UTC run, beacon absent (token unset in CI), pages/player/feed/stream unchanged
- [x] 4.2 Runbook provisioning checklist: `wrangler r2 bucket create fabaluna-backups --jurisdiction=eu`; Turnstile widget + real secrets for production; Resend sending-domain verification + production `EMAIL_FROM` on the real domain; the two Google callback URIs; the Web Analytics token; the owner uptime monitor on the health endpoint
- [x] 4.3 Runbook launch section: the sequence, the sweep list, the restore-from-JSONL procedure, heartbeat/backup check commands, rollback notes, the G1 clock (four weeks of `pnpm metrics gates --lang en`)

## 5. Content, launch, close-out

- [ ] 5.1 OWNER GATE (the §10 dependency): 12–15 tales + 2 books published on production via the pipeline; podcast directory submissions + the digest real-send placement check done with the content
- [ ] 5.2 Launch production deploy: `pnpm deploy:prod` (flag build), real Turnstile secrets live, production `AUTH_ALLOWED_EMAILS` removed, verified `EMAIL_FROM`
- [ ] 5.3 Launch sweep on `https://fabaluna.com`: robots allow branch + sitemap refs, `X-Robots-Tag` gone on public pages, sitemap 200 with content, tale page indexable + canonical at the custom origin, open sign-in end to end for a NON-allowlisted address, free 302 → audio/mpeg + paid 401, account/unsubscribe still noindex, backup object + heartbeats observable; staging re-check (still dark, still allowlisted); evidence doc recorded
- [ ] 5.4 Owner: Search Console + Bing verification (DNS TXT on the zone) + submit the sitemap and the feed; Phase 5 device checklist against production
- [ ] 5.5 Close out: `openspec validate --strict`, tasks checked, AGENTS.md current state updated (platform-foundation 10 → 12 requirements: allowlist removed, open sign-in + scheduled export + launch monitoring added), G1 clock noted
