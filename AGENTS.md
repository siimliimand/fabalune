# AGENTS.md — Fabaluna

**Fabaluna** (fabaluna.com): international classics-story platform for children — public-domain tales and chapter books, retold with AI, human-reviewed, multi-voice AI audio. Stack: **Next.js (App Router) on Cloudflare Workers via `@opennextjs/cloudflare` · D1 · R2 · KV · Turnstile**.

Separate brand from **unejutumaa.ee** (which stays Estonian-only) — **Estonian is excluded** from Fabaluna's languages.

## How I work: project manager + subagents

I act as the project manager for Fabaluna. I own the plan, break work into pieces, and delegate: up to **5 subagents in parallel** can handle any kind of task — code, research, writing, analysis, exploration. My job is to give each one a precise brief (what to do, where to look, what "done" means) and then **validate their output myself** before anything lands in the repo. Nothing a subagent produces is trusted blindly: I review it against the constraints below and the specs, fix or redo what falls short, and integrate it.

Pick each subagent's model by its work: `model: sonnet` for exploration, research and mechanical edits; leave it on the main model only for design or review that needs it.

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

Rules: always propose before implementing a feature; keep tasks checked off as work completes; archive promptly so `openspec/specs/` stays the source of truth.

Conventions specific to this project (`docs/implementation-plan.md` §9):

- `openspec/specs/` is the **product contract, written before the code**. A requirement there is binding even if it is not implemented yet. `docs/implementation-plan.md` §9.2 maps each capability to the changes that implement it; `openspec/changes/archive/` shows what is done.
- A change that implements baseline requirements without altering them needs no delta for them. It ADDs requirements for new behaviour and MODIFIES baseline ones only when a decision changes.
- Use the change names from `docs/implementation-plan.md` §10, and do not start a change from a later stage before the previous stage's gate has passed.
- Specs state behaviour, not technology. Technology choices go in the change's `design.md`.

## Current state (2026-12-04)

Full history — what each change shipped, verification evidence, run IDs, test counts — lives in `docs/status-log.md` (append new status entries THERE, not here). Finished changes: `openspec/changes/archive/`.

- **Stage 0** complete (G0 technical row met; market rows replaced by live G1/G2 data — owner decision 2026-12-04). **Stage 1 COMPLETE — all changes archived (C04–C13).** **C13 `launch-free-mvp` — THE SITE LAUNCHED AND CLOSED 2026-12-04**: 5.1 content gate met (12 en + 12 de tales + 2 books live on production; digest real-send confirmed in-inbox; en+de podcast feeds submitted to Spotify + Apple — directory acceptance pending), 5.2 launch deploy DONE (`pnpm deploy:prod` version 075dcfc4, the ALLOW_INDEXING flag build; `PRODUCTION_LAUNCHED=true` repo variable set; production AUTH_ALLOWED_EMAILS deleted — sign-in open, Turnstile fail-closed gate verified; Web Analytics beacon live), 5.3 sweep green + backups/heartbeats verified (owner's real magic-link sign-in confirmed end-to-end), 5.4 done (Search Console + Bing registered; Phase-5 device checklist; uptime monitor created), 5.5 close-out done — **archived as `2026-12-04-launch-free-mvp`; platform-foundation spec at 12 requirements** (allowlist removed; open sign-in + scheduled export + launch monitoring added); validate --all --strict 22/22. **fabaluna.com is LIVE and indexable**; www 301s to the apex; staging stays dark + allowlisted. **The G1/G2 gate clock started 2026-12-04** (`pnpm metrics gates --lang en --days 28`; ≥50% tale completion + ≥30% chapter-2 progression after four weeks). **Next: Stage 2** — the active changes are `add-subscription-checkout` (Paddle; prices from the server, MoR required), `add-localize-target-manifest`, `add-pricing-page` (in flight — public pricing page for the Paddle live-application review; uncommitted work in the tree belongs to it), plus the owed follow-up to MODIFY the `localization` slug requirement (see owner decisions); **`add-voice-sample` CLOSED AND ARCHIVED 2026-12-05 as `2026-12-05-add-voice-sample`** (21-item spec sync: content-catalog Home page MODIFIED, audio-narration + listening-analytics each ADDED a requirement; validate --all --strict 21/21; production deploy 2f9c0749 with migration 0011 — the feature SHIPS DARK until the owner listens to and approves sample drafts: en candidates 01M93NKRPZJB1MNFSPMDXVH7WH Rumpelstiltskin / 01M93NMYVFGWHJKZHYTPFR904H Cinderella / 01M93NN3MY1AM0Q807FVZ7ES3G Wolf and the Seven Kids / 01M93NN8N463VMYR1JY9T444XJ Sleeping Beauty, de 01M93NMJ8YVDF9ZT3N6J8EBA20 Rumpelstilzchen; approve with `pnpm pipeline sample approve <id> --by <name> --env production --yes`, rollback = retire, no deploy; DESIGN AMENDMENT recorded in the archived design: dialogue-mode masters record only bookend timings, so `sample cut` falls back to three evenly spaced story-body candidates the operator confirms by ear — the loudness gate refused 6 quiet windows during the real cuts, exactly as designed); **`refine-chooser-front-door` CLOSED AND ARCHIVED 2026-12-04 as `2026-12-04-refine-chooser-front-door` (20/20 tasks)**: front-door illustration + "how a story is made" section live since launch, German strings approved as-is by Sandmann (relayed 2026-12-04), specs synced (content-catalog ADDED "How a story is made" → 14 requirements + MODIFIED "Home page"; localization MODIFIED "Language chooser"; seo-discovery MODIFIED "Editorial identity"); validate --all --strict 20/20; the legal pages the Paddle LIVE application needs are live (see owner decisions below). **`fix-site-review-findings` CLOSED AND ARCHIVED 2026-12-04 as `2026-12-04-fix-site-review-findings` (52/52 tasks)**: launch blockers, SEO/LLM, UI, security and architecture fixes from the 2026-12-02 review all live on production; the last six tasks closed in-session (0.4/1.5b re-verified live; 1.2b superseded by the identical-slug decision; 5.6 production `EMAIL_UNSUBSCRIBE_SECRET` set; 6.2 staging deploy + sweep; 6.3 docs). Specs synced +7/~10 across six capabilities; validate --all --strict 21/21. Launch-build CSP note: `075dcfc4` shipped without the media-host CSP pin (covers/audio blocked) and was redeployed post-launch with it — laptop deploy scripts now pin `CSP_MEDIA_ORIGINS` (bb549a1). Infra day-of-launch: Cloudflare Email Routing forwards all @fabaluna.com → siim.liimand@gmail.com (MX/SPF/DKIM in the zone); owner-created uptime monitor on /api/health.
- **Owner decisions:** (1) **G0 market rows — DECIDED 2026-12-04: accept live data.** The blind listening test, children's engagement test and ≥5 pre-pay test are not run; G1 (tale completion, chapter-2 progression) stands in for rows 1–2, and G2's paid conversion after the paywall stands in for row 3. (2) Legal pages (terms/privacy/refund/imprint) are live since 2026-12-01 (`add-legal-pages`, archived); the owner's review of the copy is still open. (3) **Identical slugs across languages — CONFIRMED 2026-12-04** (practice since 2026-12-03): German versions keep the origin (English) slug (`sleeping-beauty`, `rumpelstiltskin`, Oz…); only `alice-im-wunderland` ever got a German slug (pre-launch, stays as its address). The pipeline still drafts target-language slugs; editors override at apply time when keeping the identical slug. Supersedes the slug map in `fix-site-review-findings` design Decision 1; a small follow-up change must MODIFY the `localization` slug requirement to match.
- **Germany:** native reviewer is **Sandmann** (decision C). German versions index only after Sandmann's sign-off. Decisions A–G confirmed — `docs/new-site-plan.md` §1.2, `docs/implementation-plan.md` §2.3.
- **Staging is seeded; production carries no seed by design.**

Gotchas (not visible from the code):

- `wrangler d1 execute <name>` resolves the database by NAME account-wide — `fabaluna-db` under `--env staging` silently hits PRODUCTION. Always pass `fabaluna-db-staging` (or use the pipeline REST ids).
- The backups bucket `fabaluna-backups` is EU-jurisdiction: reads need `--jurisdiction eu`, otherwise wrangler misreports "key does not exist".
- Only the laptop's `pnpm deploy:prod` builds with `ALLOW_INDEXING=true`; a "Deploy production" workflow dispatch rebuilds DARK.
- Remote D1 refuses reads of internal `_cf_*` tables (SQLITE_AUTH 7500) while local miniflare allows them.
- D1 REST rejects boolean params and array bodies — use sequential parameterized statements.
- A statically rendered `[lang]` route must NOT read `searchParams` (the ISR pass has none → 500).
- In-workerd code imports the schema relatively (see `src/lib/auth/server.ts`).
- Biome: `@ts-ignore` (not `@ts-expect-error`) in `worker.ts`, with a scoped `noTsIgnore` override — `@ts-expect-error` becomes TS2578 after any local build.

Custom domains are live (2026-11-27): `fabaluna.com` + `www.fabaluna.com` → production, `staging.fabaluna.com` → staging; routes in `wrangler.jsonc` (`workers_dev: true` keeps the workers.dev hosts because the Paddle webhook destination and one Google callback URI still point there). `BETTER_AUTH_URL` secrets now target the custom domains (magic-link sign-in verified working there; Google sign-in waits for two new callback URIs in the Google console — see `docs/owner-runbook.md` addendum; the CI token's Zone → DNS → Edit extension is done, custom-domain routes deploy green). Zone: Always-Use-HTTPS on, min TLS 1.2.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
