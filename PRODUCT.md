# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are parents and caregivers of children roughly 3–10, using Fabaluna in the bedtime slot: a screen-free, ad-free audio episode (~9–12 minutes) each night, on the family's phone (or a speaker setup). Short tales serve ages ~3–7, chapter books ~6–10. Reading is free; the job the product is hired for is a reliable nightly bedtime ritual, not on-demand babysitting. Success means parents paying €24/year and staying because the catalog keeps growing. (Confirmed by the owner 2026-11-28.)

## Product Purpose

Fabaluna (fabaluna.com) is an international classics-story platform for children: public-domain tales and chapter books, retold with AI, human-reviewed, and narrated with multi-voice AI audio. All stories are free to read; short-tale audio is fully free; a chapter book's first chapter audio is free and the rest is paid under one subscription (€24/year default, €2.99/month alternative) for unlimited listening in every available language. It is a separate brand from unejutumaa.ee, which remains the Estonian-language site — Estonian is excluded from Fabaluna's languages.

## Positioning

What free alternatives (LibriVox, Storynory, YouTube, Spotify Hörspiel catalogs) are not: episodes are bedtime-shaped (9–12 minutes, one-line recap open, calm close — never a cliffhanger), told by a cast of consistent character voices rather than a single reader, softened and modernized for the bedtime slot with a visible note of what was changed, delivered by a safe player (no ads, no video, no recommendations leading elsewhere, sleep timer, autoplay-next) — in small languages (German, Nordics, Finnish, Dutch) where free supply is thin and AI competition nearly absent. The defensible assets are the brand, the human editorial layer, catalog depth, quality and distribution, not the retellings themselves.

## Operating Context

- Spec-driven development: `openspec/specs/` is the product contract written before the code; changes are proposed, implemented, verified and archived through OpenSpec. A requirement there is binding even before it is implemented.
- Content production runs through a command-line pipeline (`pipeline/`): source → retell (owner-edited, similarity-gated) → localize → script → voice (ElevenLabs) → master → QA (STT word-error-rate + loudness) → publish, with cost ledgers and state manifests in a private R2 bucket.
- Every language version is indexed only after a named native reviewer signs off; review capacity is the constraint, not technology.
- Publishing cadence is a product promise: one new book and four new tales per month after launch.
- Environments: production fabaluna.com, staging staging.fabaluna.com (Cloudflare Workers, D1, R2, KV, Turnstile); CI-gated deploys from the private GitHub repo (`siimliimand/fabalune`).
- unejutumaa.ee is the sibling Estonian product; its research archive (hardware-export evidence for Yoto/Creative-Tonie, personalization learnings) informs but does not merge into this brand.

## Capabilities and Constraints

- Content: classic stories only, from the verified public-domain catalog (`docs/public-domain-stories-catalog.md`). Never copy a Gutenberg text verbatim or a modern translated edition; per-market legal exceptions (catalog §7) are binding.
- Editorial: every page carries a human-edited "about this tale" block (80–150 words: origin, author, what was changed, age guidance).
- Audio quality is a gate, not a goal: blind listening test, loudness −16 LUFS ±1, true peak ≤ −1.5 dB, automated speech-to-text check (WER ≤ 2%), cast consistency — plus the mandatory "Narrated by AI voices" label everywhere (EU AI Act Art. 50).
- Security: paid audio streams only through the Worker after an entitlement check; the private R2 bucket has no public access; no nonces in the CSP on public pages (it disables ISR); prices come from the server, never the client.
- Privacy: accounts are for adults; no child profiles, no trackers, no ads.
- Payments: Paddle as Merchant of Record (handles EU VAT and invoices).
- Languages are demand-gated: a language is added only with measured demand AND a named native reviewer; unreviewed language versions are visitable but noindex with a "beta" label. English is the master language and SEO anchor; revenue is expected mainly from German and the Nordic cluster.
- Explicitly undecided (tests to run, not decisions to make): 1 vs 3 free book chapters; €2.99 vs €3.99 monthly price in DE and the Nordics.
- On-demand TTS is deferred to Stage 6 under decision D (tales only, signed-in users, monthly spending cap).

## Brand Commitments

- Name: Fabaluna at fabaluna.com — a distinct .com brand; never shared with unejutumaa.ee's identity. Chosen to pronounce identically across EN, DE, SV, NL, NO, DA, FI, FR and RO — no "th", no diacritics (plan §13); formal EUIPO/USPTO clearance is recommended before marketing spend.
- Disclosure phrasing is binding: "Public-domain classic, retold with AI and edited by ⟨name⟩. Narrated by AI voices." (rendered as "Edited by {name}" plus the narration line).
- Existing assets: favicon.svg-derived icon set (192/512/maskable/apple-touch), `public/og-default.jpg` (the front-door illustration's crop), `public/podcast-art-<lang>.png` (1400×1400, one per language), the front-door illustration master + prompt under `pipeline/front-door/` with renditions in `public/front-door/`.

## Evidence on Hand

- Research base in `docs/`: 75+ public-domain titles ranked with per-market copyright warnings (§7), 10-language priority ranking, ~60 verified competitors with pricing, classics-vs-original demand analysis, voice-quality analysis ("flat AI voice" is the most-rejected attribute).
- Live staging and production deployments; one real title ("The Three Little Pigs") published end to end on staging with complete audio provenance at $0.076 per finished minute; verification reports in `docs/spikes/`.
- Prior product unejutumaa.ee (Estonian) as market evidence.
- Absences future work must not fabricate: no testimonials, no user metrics, no press — the product is pre-launch.

## Product Principles

1. **Bedtime is the product.** Every decision serves the calm nightly ritual — episode shape, sleep timer, autoplay-next, dark bedtime mode — not engagement maximization.
2. **Trust before growth.** Human review, visible change notes, mandatory AI disclosure, reviewer-gated languages: nothing is indexed or monetized before it has been checked by a person.
3. **Safe by construction.** No ads, no video, no recommendations leading elsewhere, no child profiles, no trackers; entitlement checks server-side.
4. **The catalog must keep growing.** The monthly cadence is a promise that retention depends on; recurring characters and sequels are planned, not improvised.
5. **Quality ships through gates.** Audio and text publish only when measured (loudness, WER, editorial checks) and approved by name.

## Accessibility & Inclusion

Target: **WCAG 2.2 AA** (confirmed by the owner 2026-11-28). Already pinned: the audio player's controls are keyboard-operable and expose playing state, position and sleep-timer/bedtime choices through accessible names, because they replace the browser's built-in media controls. The UI is operated by adults in their own language — every page is localized per language segment; children listen, they do not read the interface.
