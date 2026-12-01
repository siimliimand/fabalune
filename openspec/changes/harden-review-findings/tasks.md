## 1. Billing, streaming, backup

- [x] 1.1 Webhook: guarded subscription upsert before the event record (or one batch); retry after a failed upsert applies it
- [x] 1.2 `custom_data` tolerates unknown keys; update without `custom_data` keeps `user_id`
- [x] 1.3 Entitlement over all of a user's subscriptions; stream requires a published story/version (past_due cap NOT added: billing spec keeps access while the provider retries)
- [x] 1.4 Backup: keyset paging in a stable order; session/verification excluded, OAuth tokens redacted
- [x] 1.5 Heartbeat records the real finish time

## 2. Accounts, auth, abuse

- [x] 2.1 Shared same-origin guard on account delete, favorites, progress, email preferences, listen
- [x] 2.2 `/api/listen`: rate limit binding, body size cap, seconds clamp, published-id check
- [ ] 2.3 Unsubscribe: GET renders confirmation, POST flips; unknown user is a no-op — PARTIAL: unknown-user no-op done; GET confirmation blocked by the accounts spec ("one-step unsubscribe link", asserted by e2e/accounts.spec.ts) — needs an owner decision + MODIFIED delta
- [x] 2.4 Deletion: case-insensitive verification wipe, `paused` blocks, subscriptions unlinked
- [x] 2.5 Nightly purge of expired verification rows; magic-link tokens hashed; Turnstile hostname check
- [x] 2.6 Sign-in form reflects failed sends and resets Turnstile; no recipient emails in logs; `/dev` 404 outside development
- [x] 2.7 Account favorites link to the version's own language path; digest at most once per user per run across languages

## 3. SEO and rendering

- [x] 3.1 Alternates resolve: catalog sections, hubs, episodes, restricted versions, root chooser; hub breadcrumb via `sectionPath`
- [x] 3.2 Catalog/sitemap/feed queries independent of the 100-parameter ceiling
- [x] 3.3 Empty hubs not indexed; AI crawler groups carry the disallow list
- [x] 3.4 Player: safe storage, flush on unmount, media-session handlers cleared; stable paragraph keys
- [x] 3.5 Collection page member-id query; catalog filter constants out of the query module

## 4. Pipeline

- [x] 4.1 Non-origin languages publish as `beta` unless `--reviewed-by` (records reviewed_by/at)
- [x] 4.2 Recap reaches the publish gate; multi-chapter book publish test
- [x] 4.3 QA bound to the master digest; re-master clears QA; publish refuses stale QA
- [x] 4.4 `source` refresh keeps status; publish uploads → D1 → revalidate, config checked first
- [x] 4.5 Voice: per-item manifest persistence, storage retry separate from TTS, stale-hash refusal
- [x] 4.6 Dir state store list fix; dialogue cost/model accounting; slug validation; bracket-tag rejection; production target safety

## 5. CI and verification

- [x] 5.1 Production deploy restricted to `main`; staging drift check; actions pinned by SHA
- [x] 5.2 `pnpm check` green; workers suites green
- [x] 5.3 Owner follow-ups recorded in `docs/owner-runbook.md`
