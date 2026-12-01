## Why

A full code-quality and security review (2026-12-01) of the app, the content pipeline, scripts and CI found defects that break binding requirements (unreviewed language versions becoming indexable, books unable to publish, audio publishing without QA after a re-master), billing/entitlement integrity bugs, abuse surfaces on unauthenticated endpoints, privacy gaps in account deletion and backups, SEO defects (hreflang to 404s, D1 bound-parameter ceiling) and player robustness bugs. None of the fixes adds product scope; they make the existing specs true.

## What Changes

- **Pipeline gates**: non-origin language versions publish as `beta` unless a native reviewer sign-off is recorded (`--reviewed-by`); book recaps reach the recap gate; QA is bound to the master's content digest so a re-master invalidates it; `source` refresh never unpublishes; publish uploads before flipping D1 and checks revalidation config first; voice spend is persisted per item and not re-billed; slug validation; bracket audio-tag rejection in script lines; production-target safety.
- **Billing**: the webhook applies the subscription before recording the event (retries are safe); unknown `custom_data` keys no longer drop a paid subscription; entitlement considers all of a user's subscriptions; a missing `custom_data` on update keeps the linked user; paid streams require a published story.
- **Abuse/CSRF**: shared same-origin check on every state-changing account/data route; `/api/listen` rate-limited, size-capped, clamped.
- **Accounts/privacy**: unsubscribe GET shows a confirmation and only POST changes state; deletion matches verification rows case-insensitively, blocks on `paused`, unlinks subscription rows; expired verification rows are purged nightly; magic-link tokens stored hashed; backups omit session/verification rows and OAuth tokens; recipient emails no longer logged; `/dev` pages 404 outside development.
- **SEO**: hreflang/alternates only point at pages that resolve (catalog sections, collection hubs, episodes, market-restricted versions, root chooser); large-catalog queries avoid D1's 100-parameter ceiling; empty hubs not indexed; AI crawler groups keep the disallow list.
- **Player**: storage access never throws; leaving the page mid-playback flushes listen events and position.
- **CI**: production deploy only from `main`; staging runs the migration drift check; actions pinned by commit SHA.

## Capabilities

Implements existing requirements in `localization`, `editorial-format`, `content-pipeline`, `billing`, `audio-delivery`, `accounts`, `privacy-security`, `seo-discovery`, `player`, `platform-foundation` without altering them. No deltas unless a fix is found to contradict a written requirement (then a MODIFIED delta is added here).

## Impact

- Code across `src/`, `pipeline/`, `worker.ts`, `wrangler.jsonc` (one new rate-limit binding), `.github/workflows/`. No new dependencies, no new tables.
- Owner follow-ups (not code): a separate staging backups bucket (`fabaluna-backups-staging`, EU) so staging cannot read production exports; a custom audio domain to replace `https://*.r2.dev` in the CSP; required reviewers on the GitHub `production` environment.
