# Fabaluna — Project Documentation

**Fabaluna** (fabaluna.com) is an international classics-story platform for children: public-domain tales and chapter books, retold with AI, human-reviewed, narrated with multi-voice AI audio. Stack: Next.js on Cloudflare (Workers · D1 · R2 · KV · Turnstile). It is a **separate brand from unejutumaa.ee**, which remains the Estonian-language site — Estonian is excluded from Fabaluna's language list.

The canonical project documents live in this `docs/` directory. Copies of the originals remain in the sibling `unejutumaa/` folder as a research archive — **edit the copies here, not there.**

## Document map

| Document                                                                       | What it answers                                                                                                                                                                                                | Status                                                                                                                                  |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [`new-site-plan.md`](new-site-plan.md)                                         | **Start here.** Product model, why anyone would pay, unit economics, architecture, growth channels, SEO, legal, roadmap with validation gates, KPIs, risks                                                     | v2 (2026-11-26) — concept approved; decisions A–D confirmed 2026-11-26/27 (§1.2)                                                        |
| [`implementation-plan.md`](implementation-plan.md)                             | **How and in what order.** Stack versions, repository layout, Cloudflare resources, technical decisions, the sequence of OpenSpec changes per stage, owner track, testing, operations                          | v1 (2026-11-26) — Stage 0 complete (`add-platform-foundation` deployed and verified); Stage 1 is next (§10)                             |
| [`spikes/stage-0-technical-spike.md`](spikes/stage-0-technical-spike.md)       | Stage 0 spike report: result per spike item of plan §6.5, versions used, measured bundle size, findings, deviations from the design, answers to the open questions, the completed staging/production/CI record | `add-platform-foundation` (2026-11-26/27) — every spike item verified on staging, production and real devices; G0 met; ready to archive |
| [`owner-runbook.md`](owner-runbook.md)                                         | Step-by-step owner actions: decisions A–G, accounts and keys (Cloudflare, GitHub, Resend, Google, Paddle), what to hand the coordinator, and the staging/device checklists                                     | `add-platform-foundation` (2026-11-26/27) — completed 2026-11-27; all phases executed, kept as a record                                 |
| [`language-priority-analysis.md`](language-priority-analysis.md)               | Where to launch: 10 languages/countries ranked by demand, competition density and monetization readiness                                                                                                       | Final research (2026-11-26). §6 wave table superseded by plan §2.5 — kept for ranking evidence and market corrections                   |
| [`public-domain-stories-catalog.md`](public-domain-stories-catalog.md)         | What to publish: 75+ public-domain tales/books ranked by measured popularity, copyright status (EU + US), per-market legal warnings (§7)                                                                       | Final research (2026-11-26)                                                                                                             |
| [`competitor-analysis.md`](competitor-analysis.md)                             | The landscape: ~60 verified competitors with pricing, positioning and features, per region                                                                                                                     | Final research (2026-11-26)                                                                                                             |
| [`classics-vs-original-analysis.md`](classics-vs-original-analysis.md)         | Do users want classics or original AI stories? → classics are the expected _free_ layer everywhere; originals/personalization are the paid precedent                                                           | Final research (2026-11-26)                                                                                                             |
| [`voice-cloning-vs-premade-analysis.md`](voice-cloning-vs-premade-analysis.md) | Do users use voice cloning / self-generated stories? → premade wins; "flat AI voice" is the most-rejected attribute → defines the audio quality bar                                                            | Final research (2026-11-26)                                                                                                             |

## Specifications and work in progress

Requirements are not kept in this directory. They live in OpenSpec:

- `../openspec/specs/` — the product contract: 14 capabilities written before the code (list and mapping to changes in `implementation-plan.md` §9.2).
- `../openspec/changes/` — proposed and active changes. First change: `add-platform-foundation` (the Stage 0 technical spike) — implemented, deployed and verified (staging + production, real devices; G0 met), ready to archive; results in `spikes/stage-0-technical-spike.md`.

## Decisions A–G — confirmed 2026-11-26/27

All seven were confirmed by the owner — the record is in `new-site-plan.md` §1.2 and `implementation-plan.md` §2.3:

- **A — Pricing:** sell €24/year ("€2/month, billed yearly") as the default plus €2.99/month, instead of flat €2/month (payment fixed fees eat a monthly plan alive: ~€1.10 vs ~€1.70 net).
- **B — Payments:** Paddle (Lemon Squeezy is shutting down, stops processing 2027-03-31).
- **C — Languages:** drop "50+ languages"; add a language only with measured demand **and** a named native reviewer.
- **D — On-demand TTS:** tales only, signed-in users only, monthly spending cap, deferred until Stage 6.

Three further decisions raised by the implementation plan (§2.3): **E** — localized URL path segments; **F** — GitHub private repo + Actions (repo `siimliimand/fabalune`, CI live); **G** — paid waitlist via whichever provider approves first.

Standing action item: register **fabaluna.com / .eu / .app** (~$30) — verified unregistered on 2026-11-26 (plan §13, item 1).

## External references (live in the `unejutumaa/` folder, not here)

- **unejutumaa.ee improvement roadmap** — `unejutumaa/improvement-roadmap.md`: hardware-export evidence (Yoto / Creative-Tonie) cited by plan §2.1; personalization learnings referenced by plan §10 Stage 6.
- **ai-bedtime-stories WordPress plugin** — `unejutumaa/wp-content/plugins/ai-bedtime-stories`: the proven content pipeline (LLM retelling prompts, speaker-script JSON format, per-line regeneration) that plan §8 reuses for the Fabaluna command-line pipeline.
