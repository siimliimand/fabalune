# AGENTS.md — Fabaluna

**Fabaluna** (fabaluna.com): international classics-story platform for children — public-domain tales and chapter books, retold with AI, human-reviewed, multi-voice AI audio. Stack: **Next.js (App Router) on Cloudflare Workers via `@opennextjs/cloudflare` · D1 · R2 · KV · Turnstile**.

Separate brand from **unejutumaa.ee** (which stays Estonian-only) — **Estonian is excluded** from Fabaluna's languages.

## Documentation

Start with `docs/README.md` (index). The plan is `docs/new-site-plan.md`; research basis is in the same directory (language priority, PD catalog, competitors, classics-vs-original, voice quality).

## Hard constraints

- **Content:** classic stories only, from the verified public-domain catalog (`docs/public-domain-stories-catalog.md`). Never copy a Gutenberg text verbatim or a modern translated edition — per-market exceptions are binding (catalog §7).
- **Editorial:** every page carries a human-edited "about this tale" block. Language versions are indexed only after a native reviewer signs off; unreviewed versions are `noindex` + "beta" label.
- **Audio:** must pass the quality bar (plan §2.4). The label "Narrated by AI voices" is mandatory everywhere (EU AI Act Art. 50, applies since 2026-08-02).
- **Security:** paid audio streams only through the Worker after an entitlement check; the private R2 bucket has no public access. No nonces in the CSP on public pages (it disables ISR).
- **Privacy:** accounts are for adults; no child profiles, no trackers, no ads (plan §9).
- **Payments:** Merchant of Record required — Paddle vs Stripe Managed Payments still undecided (plan §1.2, proposal B). Prices come from the server, never the client.
- **Roadmap discipline:** the stage gates in plan §10 are stop/continue conditions — don't build ahead of a passed gate.

## Workflow: OpenSpec (spec-driven development)

- `/opsx-propose <name>` — propose a change: creates `openspec/changes/<name>/` with proposal → specs → design → tasks
- `/opsx-apply <name>` — implement an approved change task by task
- `/opsx-verify <name>`, `/opsx-archive <name>` — verify implementation, archive when done (moves specs into `openspec/specs/`)
- `/opsx-explore`, `/opsx-continue` — open-ended exploration, resume an in-progress change

Rules: always propose before implementing a feature; keep tasks checked off as work completes; archive promptly so `openspec/specs/` stays the source of truth.

## Current state (2026-11-26)

Pre-code. Planning complete (plan v2); four decisions in `docs/new-site-plan.md` §1.2 (A pricing, B payments, C languages, D on-demand TTS) await the owner. First implementation milestone: **Stage 0 validation** (plan §10) — register domains, audio + technical spike, landing page with price test.
