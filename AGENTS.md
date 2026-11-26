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
- **Payments:** Merchant of Record required — Paddle vs Stripe Managed Payments still undecided (plan §1.2, proposal B). Prices come from the server, never the client.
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

## Current state (2026-11-26)

The Stage 0 technical spike (`add-platform-foundation`) is implemented, validated and audited: every server-side spike item of site plan §6.5 passes locally — ISR with on-demand revalidation, D1 read/write, magic-link sign-in (allowlist refusal included), sandbox webhook handling, range streaming of a private R2 file, bundle at ~1.8 MiB of the 7 MiB budget. Task 12.5 is done and recorded (`pnpm check` green: 166 Vitest tests across 13 files + edge check + bundle gate; 18/18 Playwright e2e; `openspec validate --strict` valid), and a five-auditor validation pass (spec coverage, design fidelity, security, code/test quality, task fullness) found no gaps — its fixes are applied and its follow-ups are recorded in the spike report §7.1. Results and findings: `docs/spikes/stage-0-technical-spike.md`. Remaining: staging deployment and device verification — blocked on owner accounts (tasks 1.1–1.6). Decisions A–G were decided by the owner on 2026-11-26 (yearly-first pricing, Paddle, demand-gated languages, deferred on-demand audio, localized URL segments, GitHub, paid waitlist) — recorded in `docs/new-site-plan.md` §1.2 and `docs/implementation-plan.md` §2.3.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
