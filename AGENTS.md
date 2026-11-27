# AGENTS.md — Fabaluna

**Fabaluna** (fabaluna.com): international classics-story platform for children — public-domain tales and chapter books, retold with AI, human-reviewed, multi-voice AI audio. Stack: **Next.js (App Router) on Cloudflare Workers via `@opennextjs/cloudflare` · D1 · R2 · KV · Turnstile**.

Separate brand from **unejutumaa.ee** (which stays Estonian-only) — **Estonian is excluded** from Fabaluna's languages.

## How I work: project manager + subagents

I act as the project manager for Fabaluna. I own the plan, break work into pieces, and delegate: up to **5 subagents in parallel** can handle any kind of task — code, research, writing, analysis, exploration. My job is to give each one a precise brief (what to do, where to look, what "done" means) and then **validate their output myself** before anything lands in the repo. Nothing a subagent produces is trusted blindly: I review it against the constraints below and the specs, fix or redo what falls short, and integrate it.

## Documentation

Start with `docs/README.md` (index). `docs/new-site-plan.md` is the product plan (what and why). `docs/implementation-plan.md` is the build plan (stack versions, repository layout, Cloudflare resources, technical decisions, the ordered list of changes). Research basis is in the same directory (language priority, PD catalog, competitors, classics-vs-original, voice quality).

## Hard constraints

- **Content:** classic stories only, from the verified public-domain catalog (`docs/public-domain-stories-catalog.md`). Never copy a Gutenberg text verbatim or a modern translated edition — per-market exceptions are binding (catalog §7).
- **Editorial:** every page carries a human-edited "about this tale" block. Language versions are indexed only after a native reviewer signs off; unreviewed versions are `noindex` + "beta" label.
- **Audio:** must pass the quality bar (plan §2.4). The label "Narrated by AI voices" is mandatory everywhere (EU AI Act Art. 50, applies since 2026-08-02).
- **Security:** paid audio streams only through the Worker after an entitlement check; the private R2 bucket has no public access. No nonces in the CSP on public pages (it disables ISR).
- **Privacy:** accounts are for adults; no child profiles, no trackers, no ads (plan §9).
- **Payments:** Merchant of Record required — **Paddle, confirmed 2026-11-26/27** (decision B; sandbox verified end to end during Stage 0). Live Paddle setup belongs to `add-subscription-checkout`. Prices come from the server, never the client.
- **Roadmap discipline:** the stage gates in plan §10 are stop/continue conditions — don't build ahead of a passed gate.

## Workflow: OpenSpec (spec-driven development)

- `/opsx-propose <name>` — propose a change: creates `openspec/changes/<name>/` with proposal → specs → design → tasks
- `/opsx-apply <name>` — implement an approved change task by task
- `/opsx-verify <name>`, `/opsx-archive <name>` — verify implementation, archive when done (moves specs into `openspec/specs/`)
- `/opsx-explore`, `/opsx-continue` — open-ended exploration, resume an in-progress change

Rules: always propose before implementing a feature; keep tasks checked off as work completes; archive promptly so `openspec/specs/` stays the source of truth.

Conventions specific to this project (`docs/implementation-plan.md` §9):

- `openspec/specs/` is the **product contract, written before the code**. A requirement there is binding even if it is not implemented yet. `docs/implementation-plan.md` §9.2 maps each capability to the changes that implement it; `openspec/changes/archive/` shows what is done.
- A change that implements baseline requirements without altering them needs no delta for them. It ADDs requirements for new behaviour and MODIFIES baseline ones only when a decision changes.
- Use the change names from `docs/implementation-plan.md` §10, and do not start a change from a later stage before the previous stage's gate has passed.
- Specs state behaviour, not technology. Technology choices go in the change's `design.md`.

## Current state (2026-11-27)

The Stage 0 technical spike (`add-platform-foundation`) is complete and archived as `openspec/changes/archive/2026-11-27-add-platform-foundation` — **76/76 tasks**, gate **G0 met** on staging and production (ISR with the full on-demand revalidation cycle, D1 read/write, magic-link + Google sign-in with the allowlist refusal, Paddle sandbox webhooks end to end, range streaming of a private R2 file, device checklists on iPhone Safari + Android Chrome). Full evidence in `docs/spikes/stage-0-technical-spike.md` §8.2 (deploy lessons in findings 18–24); the `platform-foundation` capability lives in `openspec/specs/` (+10 requirements). CI is live on GitHub (`siimliimand/fabalune`, private): checks-gated staging deploys green, failure drill passed.

Stage 1 has begun: `add-content-model` (C04) is complete — **18/18 tasks**, archived 2026-11-27 as `openspec/changes/archive/2026-11-27-add-content-model`. Migration 0002 (`drizzle/0001_nervous_dragon_lord.sql`, additive-only) carries the full content schema — `collections`, `voices`, `story_cast`, `story_restrictions`, SEO/est-minutes/text-version columns, audio provenance — applied to local, staging and production D1. The typed query layer `src/db/queries/content.ts` is the single content read surface (published-only default with an explicit include-unpublished escape hatch; the free/paid boundary and market restrictions are applied in SQL — pages must not bypass it, `add-story-pages` consumes it). Shared helpers: `src/lib/ulid.ts` and `src/lib/audio/r2-key.ts` (the stream redirect validates the key before redirecting; corrupt key → 500). The seed is full-model and idempotent (staging is seeded; production carries no seed by design). `content-catalog` gained the Collections requirement (+1 → 7 requirements). Verified live: staging health + playback gates (free 302 → audio/mpeg, paid 401/403), production health + isolation (0 subscription/webhook/content rows; a staging-secret-signed webhook → 401, re-proven 2026-11-27 with the exact secret). A device-matrix e2e exists: `pnpm test:e2e:devices` (iPhone WebKit + Android Pixel against the local preview) — WebKit exposed and fixed a real bug (the local preview emitted `__Secure-…; Secure` cookies over plain http, so sign-in never stuck in Safari-engine browsers); the physical-only device checks (lock-screen controls, backgrounding) remain in `docs/owner-runbook.md` Phase 5. `add-story-pages` (C06) is complete — **23/23 tasks**, verified (`openspec validate --strict` + the pre-archive verification: 5/5 requirements, 12/12 scenarios mapped to code), archived 2026-11-27 as `openspec/changes/archive/2026-11-27-add-story-pages`. It shipped the full public page tree per language: language chooser at `/`, home with the deterministic nightly "tonight's story" (UTC-midnight revalidate), catalog with client-side filters over a server-rendered list (age matches by overlap, length buckets from the query layer's constants), tale page, book overview with free/paid markers, episode pages (free player vs LockedPanel — no price, no checkout, Stage 2 wires it), collection hubs, About + editorial-policy; `next-intl` 4.16.2 without middleware (request config keyed by the validated `[lang]`, `setRequestLocale`, client `CatalogBrowser` gets strings as props); the validated `[section]` segment per decision E (`src/lib/sections.ts`, wrong word → 404); cache wrappers `src/lib/stories.ts` over the query layer with tags `story:<id>`/`catalog:<lang>`/`lang:<lang>` (+ member tags on collection hubs) — the contract `src/lib/cache-tags.ts` pins; beta language versions are visitable (label + noindex) via the query layer's `includeBeta` detail-page mode while every listing stays published-only (boundary in SQL, recorded as the design amendment); seed gained one beta fixture (additive, fixed ULIDs). `content-catalog` is now 10 requirements (+ Catalog browsing, Story addresses, Home page), `localization` 10 (+ Localized section segment, Language chooser). Verified live: local (`pnpm check` green, 34/34 e2e incl. the new `e2e/pages.spec.ts`, 68/68 device matrix), staging sweep on `https://staging.fabaluna.com` (pages, beta noindex, 404 paths, free 302 → audio/mpeg, paid 401, revalidate endpoint), production deploy + empty-catalog verification (home empty state, content 404s, noindex posture, isolation 0 rows) — evidence in `docs/spikes/story-pages-staging-verification.md`. NEXT: implement `add-audio-player` (C07, plan §10; depends on C06 `add-story-pages` ✓) — scaffolded 2026-11-27 (`openspec/changes/add-audio-player/`, empty), proposal not yet written. Decisions A–G all confirmed 2026-11-26/27 (yearly-first pricing, Paddle, demand-gated languages, deferred on-demand audio, localized URL segments, GitHub, paid waitlist) — recorded in `docs/new-site-plan.md` §1.2 and `docs/implementation-plan.md` §2.3.

Custom domains are live (2026-11-27): `fabaluna.com` + `www.fabaluna.com` → production, `staging.fabaluna.com` → staging; routes in `wrangler.jsonc` (`workers_dev: true` keeps the workers.dev hosts because the Paddle webhook destination and one Google callback URI still point there). `BETTER_AUTH_URL` secrets now target the custom domains (magic-link sign-in verified working there; Google sign-in waits for two new callback URIs in the Google console — see `docs/owner-runbook.md` addendum; the CI token's Zone → DNS → Edit extension is done, custom-domain routes deploy green). Zone: Always-Use-HTTPS on, min TLS 1.2.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
