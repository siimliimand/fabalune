# New Site Plan — International Classics Story Platform (Next.js on Cloudflare)

**Date:** 2026-11-26 · **Version:** v2 (revised after critical review, same day) · **Status:** Concept approved; 4 changes need owner confirmation (§1.2)
**Relationship to existing products:** **unejutumaa.ee remains the Estonian-language site and keeps Estonian.** The new site is a **separate .com brand** — Estonian is **excluded** from its language list.
**Companion documents:** `public-domain-stories-catalog.md` (what to publish, legal status) · `language-priority-analysis.md` (where to launch) · `classics-vs-original-analysis.md` and `voice-cloning-vs-premade-analysis.md` (what users want) · `competitor-analysis.md`. All are in this `docs/` directory.
**Canonical location:** the Fabaluna project root's `docs/` directory. The copies in the unejutumaa folder are the research archive — edit here, not there.

---

## 0. Review summary — what changed in v2 and why

**Verdict:** the product idea and the stack are sound, and audio production is cheaper than v1 assumed. The plan was weak in four places that decide success: it never tested whether parents will pay for AI-narrated classics, its revenue math was wrong, it had no way to get listeners other than SEO, and it promised 50+ languages that one person cannot review. v2 fixes the facts, adds validation gates before money and months are spent, and adds a distribution plan.

| #   | Problem found in v1                                                                                                                                                                                                                                                                                                                           | Change in v2                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1   | **The paid offer contradicts our own research.** `classics-vs-original-analysis.md` §3 found that classics are the _free_ layer everywhere and "no product prices classics separately". Free human-read versions of every launch book already exist (LibriVox, Storynory, YouTube, Spotify). v1 called the funnel "validated".                | §2.2 states honestly why someone would pay; §3 adds a validation gate (listening test + price test) **before** the build. |
| 2   | **Revenue per subscriber was overstated by ~60%.** v1: "≈ €1.80 net" of €2. Actual: **≈ €1.05–1.15** after VAT and the payment provider's fixed fee.                                                                                                                                                                                          | §4 corrects the math and proposes annual-first pricing that keeps the "€2/month" headline.                                |
| 3   | **No distribution plan.** SEO was the only channel, and English head terms ("Cinderella story") are the hardest SERPs for a new domain. The demand data in our research is YouTube and podcast listening, which v1 ignored.                                                                                                                   | New §5: podcast feeds, YouTube test, email, hardware communities, realistic SEO targeting.                                |
| 4   | **50+ machine-translated languages on a new domain** matches Google's "scaled content abuse" definition, and nobody can review them.                                                                                                                                                                                                          | Languages become demand-led. A language is indexed only when it has a named reviewer (§2.5, §7).                          |
| 5   | **AI narration is the most-rejected attribute in our own research** ("flat AI voice"), yet v1 had no quality gate.                                                                                                                                                                                                                            | §2.4 audio quality bar: blind listening test, loudness rules, automated speech-to-text check, cast consistency.           |
| 6   | **Outdated or wrong technical facts** (verified today, see Appendix A): Lemon Squeezy is shutting down; ElevenLabs v3 is now the previous generation (v4 is out at the same price); R2 presigned URLs do not work on custom domains; a nonce-based CSP switches off ISR; FAQ/HowTo rich results no longer exist; there is no "audio sitemap". | Corrected in §1, §6, §7, §9.                                                                                              |
| 7   | **Internal inconsistencies:** German was in wave 1 but missing from the roadmap; the cost line assumed 10 languages in wave 1; the MVP needed finished audio weeks before the pipeline was scheduled.                                                                                                                                         | Roadmap rebuilt (§10); costs recalculated (§4.2).                                                                         |
| 8   | **Translation was treated as localization.** A German "Aschenputtel" translated from an English Perrault-style Cinderella is the wrong story for Germans.                                                                                                                                                                                     | §2.3: per-language canon, local titles and names, local classics per market.                                              |
| 9   | **The real cost was hidden.** TTS is ~€130–270 per language. Human review of 12–24 hours of audio per language is the bottleneck and the bigger bill.                                                                                                                                                                                         | §4.2 budgets review time; §2.5 rolls out one language at a time.                                                          |
| 10  | **No success metrics, no stop conditions, no retention plan** once a family has heard the catalog.                                                                                                                                                                                                                                            | §10 gates, §11 KPIs, §2.1 publishing cadence.                                                                             |

---

## 1. Decisions

### 1.1 Decision table

| Decision         | Choice                                                                                                              | v2 status                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Brand/domain     | Separate new **.com** brand (**Fabaluna → fabaluna.com**, §13); unejutumaa.ee untouched (Estonian only)             | Kept                                                                                         |
| Content          | **Classic stories only** at launch, from the verified public-domain (PD) catalog                                    | Kept                                                                                         |
| Free/paid        | **All stories free to read. Short tales: audio fully free. Chapter books: first chapter audio free, the rest paid** | Kept; number of free chapters becomes a test (1 vs 3)                                        |
| Price            | **~€2/month** subscription, unlimited listening                                                                     | **Proposed change (A)** — keep the €2/month headline as a yearly plan                        |
| Languages        | Text and multi-voice audio in waves — Estonian excluded                                                             | **Proposed change (C)** — "50+" replaced by demand-led rollout                               |
| Stack            | **Next.js + @opennextjs/cloudflare** on Cloudflare Workers · D1 · R2 · KV · Turnstile · WAF                         | Kept (confirmed: supports Next.js 15/16, ISR)                                                |
| Auth             | **better-auth** on Workers (magic link + Google OAuth), data in D1                                                  | Kept                                                                                         |
| Payments         | Merchant of record (handles EU VAT and invoices)                                                                    | **Updated (B)** — Lemon Squeezy removed; Paddle vs Stripe Managed Payments                   |
| Admin            | Custom admin inside the Next.js app                                                                                 | Kept; a command-line pipeline comes first (§8)                                               |
| Audio generation | Top languages pre-generated; long-tail languages on demand, cached in R2                                            | **Proposed change (D)** — on-demand restricted and deferred                                  |
| TTS              | ElevenLabs multi-voice                                                                                              | **Updated** — test Eleven v4 against v3 in the spike (same price)                            |
| MVP              | **English only**, then scale                                                                                        | Kept; MVP is 12–15 tales + 2 books, growing to 20 tales + 4–5 books before the paywall opens |

### 1.2 Changes that need owner confirmation

**Decided by the owner on 2026-11-26:** **A** — yearly-first (€24/year default + €2.99/month). **B** — **Paddle** (decided directly; the provider-neutral billing interface keeps Stripe Managed possible if Paddle's terms disappoint). **C** — accepted (drop "50+ languages"; demand + native reviewer gate each language). **D** — accepted (on-demand audio restricted and deferred to Stage 6).

|       | Proposal                                                                                                                           | Why                                                                                                                                                                                                                      | If rejected                                                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| **A** | Sell **€24/year ("€2/month, billed yearly")** as the default plan, plus **€2.99/month** for people who want monthly                | The provider's fixed fee (~€0.45) is charged 12 times a year on a monthly plan and once on a yearly plan. Net per subscriber rises from ~€1.10 to ~€1.50–1.90 per month, and yearly billing removes monthly churn (§4.1) | Keep flat €2/month and accept ~€1.10 net; break-even needs ~55% more subscribers |
| **B** | Choose between **Paddle** (ask for their under-$10 pricing) and **Stripe Managed Payments** after getting both quotes              | Lemon Squeezy closed sign-ups on 2026-11-16 and stops processing on 2027-03-31                                                                                                                                           | — (Lemon Squeezy is not available)                                               |
| **C** | Drop "50+ languages" as a goal. Add a language when there is measured demand **and** a native reviewer                             | Unreviewed machine translation for children is a brand risk and a Google spam-policy risk; review capacity is the constraint, not technology                                                                             | Keep 50+ as text-only, `noindex`, labelled "beta" until reviewed                 |
| **D** | On-demand audio: **tales only, signed-in users only, monthly spending cap, delivered by email when ready**, and not before Stage 6 | An open "generate on first request" endpoint lets any bot spend our TTS budget, takes minutes at bedtime, and publishes audio nobody has heard                                                                           | Build as v1 described, but with a hard monthly cap                               |

---

## 2. Product model

### 2.1 Two content types

| Type             | Example                                                                                         | Age  | Reading          | Audio                                 | Role                                                              |
| ---------------- | ----------------------------------------------------------------------------------------------- | ---- | ---------------- | ------------------------------------- | ----------------------------------------------------------------- |
| **Short tale**   | Cinderella, The Tortoise and the Hare (7–10 min, one episode)                                   | 3–7  | Free             | **Free**                              | Traffic, habit ("story of the day"), podcast and YouTube material |
| **Chapter book** | The Wizard of Oz, Pinocchio, Alice, The Jungle Book, The Wind in the Willows, The Secret Garden | 6–10 | Free (full text) | **First chapter free, the rest paid** | Revenue: one episode per night is a recurring habit               |

**What the subscription includes:** every paid episode in every available language; MP3 download for offline listening and for Yoto / Creative-Tonie cards (DACH and French families already own these players; evidence in the unejutumaa.ee roadmap §16, kept in the sibling `unejutumaa/` project folder); every new book as it is published.

**What stays free:** all texts, all tale audio, the first chapter(s) of every book, sleep timer, and (with a free account) favorites and resume-across-devices.

**Publishing cadence is part of the product.** Five books is about 140 episodes, so a family listening nightly finishes the paid catalog in under five months and then cancels. Commit to **one new book and four new tales per month** after launch. The catalog supports this for years: Baum wrote 13 Oz sequels (all PD), and recurring characters are what the research says children want.

**Tests to run, not decisions to make now:** first chapter free vs first three chapters free; €2.99 vs €3.99 monthly in DE and the Nordics, where local competitors charge €3–10.

### 2.2 Why would anyone pay? (the central risk)

Every launch book has free competition: LibriVox (volunteer-read, unabridged), Storynory (free human-read tales, 20 years of authority), YouTube, and in Germany Spotify's large Hörspiel catalog. Our research found no AI product that charges for classics on their own. The paid precedents for classic-led audio are all human-narrated (Readmio, Sooper Books' premium app, Muinasjutud.ee at €2.99/month), so demand for paid classics exists but has only been shown for human voices. The offer therefore has to be something the free versions are not:

1. **Bedtime-shaped.** Every episode is 9–12 minutes, starts with a one-line recap, and ends calmly. An unabridged chapter of _The Secret Garden_ runs about 20 minutes and ends wherever the author stopped.
2. **A cast, not a reader.** Narrator plus consistent character voices, presented as a screen-free audio drama.
3. **Softened for the bedtime slot** and modern in values, with a visible note of what was changed.
4. **A safe player:** no ads, no video, no recommendations leading elsewhere, sleep timer, autoplay-next.
5. **Small languages.** In Finnish, Norwegian, Danish, Swedish and Dutch, free supply is thin and AI competition is nearly absent (`language-priority-analysis.md`). **English is the SEO anchor and the master language; expect the revenue from German and the Nordic cluster.**

If the Stage 0 test shows that parents will not pay for this, the fallback is already researched: classics stay the free layer and the paid layer becomes personalization (the child placed inside the tale), as unejutumaa.ee does and as Oscar Stories pivoted to.

### 2.3 Editorial format (write this "story bible" once, apply to every text)

| Rule                    | Specification                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tale length             | 900–1,400 words (7–10 minutes)                                                                                                                                      |
| Book episode length     | 1,200–1,600 words (9–12 minutes); long books are re-divided into episodes of this size rather than following original chapters                                      |
| Episode shape           | Episode 2 onward opens with a one-sentence recap; every episode ends on a calm beat, never a cliffhanger                                                            |
| Source                  | A fresh AI retelling from a PD source text. Never copy a Gutenberg text verbatim (duplicate content) or a modern edition (copyright; see catalog §7)                |
| Modernization           | Keep the plot structure and the iconic moments that make the tale recognizable. Soften violence and fear, update dated values, remove content flagged in catalog §7 |
| "About this tale" block | 80–150 words written or edited by a human: origin, author, what we changed, age guidance. This is the page's unique value for parents and for search                |
| Labels                  | "Public-domain classic, retold with AI and edited by ⟨name⟩. Narrated by AI voices."                                                                                |

**Localization is not translation.** For each language keep a localization sheet: the locally known title and character names (Aschenputtel, Rotkäppchen, Rödluvan, Roodkapje), the traditional opening formula, and which version of the tale that country knows (Germans know the Grimm Cinderella with the tree and the birds; English speakers know Perrault's pumpkin and godmother). Where the original was written in the target language, retell from that original: Grimm from German, Andersen from Danish, Perrault from French, Asbjørnsen & Moe from Norwegian. Everything else is translated from the reviewed English master.

**Local classics open each market.** Add 3–5 titles per language from catalog §6: Asbjørnsen & Moe (NO), Elsa Beskow and _Nils Holgersson_ (SV), Topelius (FI/SV), Andersen (DA). Check the per-country exceptions in catalog §7 before publishing (_The Little Prince_ in France, Peter Pan in the UK, Winnie-the-Pooh in the EU until 2027, _Prinsessan Tuvstarr_ until 2055).

### 2.4 Narration and the audio quality bar

The pipeline shape is proven by the unejutumaa.ee plugin: an LLM turns the text into a speaker script (`{lines: [{speaker, tone, pause_after_ms, text}]}`), speech is generated, and the parts are merged. **What is not proven is ElevenLabs quality across languages.** The plugin uses jutusta.ee, in Estonian only. Treat multi-language quality as an open question until the spike answers it.

| Requirement                               | How                                                                                                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sounds like a performance, not a robot    | Blind test in Stage 0: 10–15 families per language hear our episode and a human-read reference. Pass = at least 70% say they would play ours at bedtime                               |
| Same character, same voice, every chapter | A cast sheet per story and language (character → voice ID, settings, seed), stored in the database and reused                                                                         |
| Bedtime-safe sound                        | Normalize every episode to one loudness target (start at −16 LUFS, true peak ≤ −1.5 dB), apply a limiter, forbid shouting and sudden sound effects in the script, fade out the ending |
| Names pronounced correctly                | A pronunciation list per language                                                                                                                                                     |
| No skipped or invented words              | Automatic check: transcribe each generated episode with speech-to-text (ElevenLabs Scribe, $0.20/hour) and compare with the script; flag mismatches for regeneration                  |
| Human sign-off                            | Owner listens to English and German. Other languages: a paid native listener reads along while listening (one pass covers text and audio)                                             |
| Regeneration without paying twice         | Keep the script and every generated segment in R2; re-merge after fixing one line                                                                                                     |
| Read-along later                          | Store word or line timings from the speech-to-text pass now; highlighting text in sync is then cheap to add                                                                           |

**Spike question:** ElevenLabs' Text to Dialogue endpoint generates several speakers in one request (v4 and v3; keep each request under about 2,000 characters and join the pieces). Compare it with the plugin's line-by-line method on naturalness, consistency and how easily one bad line can be fixed.

### 2.5 Language plan (Estonian excluded — owned by unejutumaa.ee)

Ranking and evidence are in `language-priority-analysis.md`. v2 changes the rollout mechanics, not the ranking.

| Wave           | Languages                              | What ships                                               | Entry condition                                                             |
| -------------- | -------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------- |
| **W1a**        | **EN**                                 | MVP: tales + books, owner-reviewed                       | —                                                                           |
| **W1b**        | **DE**                                 | Full audio; Grimm retold from the German originals       | Gate G2 passed (§10)                                                        |
| **W1.5**       | **FI, NO, SV, NL, DA** — one at a time | Lean set first: 20 tales + 2 books + 3–5 local classics  | Previous language live; a native reviewer contracted; keyword research done |
| **W2**         | **FR, RO**                             | Lean set                                                 | W1.5 languages repay their launch cost (§11)                                |
| **W3**         | JA, HE, CS, EL, BG, HR                 | Opportunistic                                            | Reviewer available and measured demand                                      |
| **Text first** | ES, IT, PL                             | Reviewed text, no audio spend until traffic justifies it | Reviewer available                                                          |
| **Demand-led** | HI, AR, ID, VI, ZH, TR, UA and others  | Added when requests pass a threshold                     | Proposal C                                                                  |
| **Not served** | RU                                     | No checkout (sanctions)                                  | —                                                                           |

Order inside W1.5 follows two things: the score in the analysis (NO 7.3, FI 6.9, SV and NL 6.6, DA 6.5) and which reviewer is found first. The analysis found no AI story product in Finnish and notes that Tonies paused Finland in January 2026, so Finnish is the suggested first.

**Rules:** a language's pages are indexed only after a native reviewer has passed them. Unreviewed languages, if published at all, are `noindex` and labelled "beta". `hreflang` links only reviewed versions.

---

## 3. Riskiest assumptions and how each is tested

| Assumption                                  | Test                                                                   | Pass                                                                | When    |
| ------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------- | ------- |
| Parents accept AI narration of this quality | Blind listening test, EN and DE (§2.4)                                 | ≥ 70% "would play at bedtime"; no majority "flat/robotic" comments  | Stage 0 |
| Children listen to the end and ask for more | Same families use 3 tales + Oz episodes 1–5 for a week                 | Most children finish ≥ 2 of 3 tales and ask for the next Oz episode | Stage 0 |
| Parents pay for classics                    | Price shown on the landing page with a real pre-order or paid waitlist | ≥ 10 of 15 test families say they would pay; ≥ 5 actually pre-pay   | Stage 0 |
| The stack works as designed                 | Technical spike (§6.5)                                                 | All spike items pass on real devices                                | Stage 0 |
| Free listeners reach the paywall            | Share of book listeners who finish chapter 1 and try chapter 2         | ≥ 30%                                                               | Stage 1 |
| The paywall converts                        | Checkout started per paywall view; paid share of monthly listeners     | ≥ 5%; ≥ 1%                                                          | Stage 2 |
| A new language repays its launch cost       | Net revenue from that language vs its TTS and review cost              | Payback within 6 months                                             | Stage 5 |

The numeric thresholds are starting values chosen so that a failure is unambiguous. Recalibrate them once real data exists.

---

## 4. Unit economics (corrected)

### 4.1 What a subscriber is really worth

Assumptions: prices include VAT; Paddle list fee 5% + $0.50 (≈ €0.45), charged on the VAT-inclusive total; VAT 19% (Germany) to 25% (Sweden, Denmark, Norway).

| Plan                          | Price  | After VAT    | Paddle fee | **Net to us**    | Net per month |
| ----------------------------- | ------ | ------------ | ---------- | ---------------- | ------------- |
| v1 plan: monthly              | €2.00  | €1.60–1.68   | €0.55      | **€1.05–1.13**   | €1.05–1.13    |
| Proposed: monthly             | €2.99  | €2.39–2.51   | €0.60      | **€1.79–1.91**   | €1.79–1.91    |
| Proposed: yearly ("€2/month") | €24.00 | €19.20–20.17 | €1.65      | **€17.55–18.52** | €1.46–1.54    |
| Test in DE/Nordics: monthly   | €3.99  | €3.19–3.35   | €0.65      | **€2.54–2.70**   | €2.54–2.70    |

- v1's "≈ €1.80 net" ignored VAT and the fixed fee. At €2.00 monthly we keep 52–57% of what the customer pays.
- Paddle offers custom pricing for products under $10: ask before signing. Stripe Managed Payments has a lower fixed fee (about 5.7% + €0.25 on EEA cards including Stripe Billing, per a third-party comparison), which would give ≈ €1.24–1.32 on a €2.00 monthly plan. Confirm it accepts an Estonian company and covers tax in our target countries.
- Set local price points in SEK, NOK and DKK instead of converting euros.

### 4.2 Costs

| Item                                           | Cost                                                                                                                                                                                                |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare Workers Paid                        | $5/month plus usage. D1, KV and R2 stay within included amounts for a long time; R2 egress is free                                                                                                  |
| ElevenLabs speech                              | **$0.08 per 1,000 characters ≈ $0.08 per finished minute** (v4, v3 and Multilingual v2 cost the same). Budget 2.5× for retakes                                                                      |
| — full set per language                        | 20 tales + 5 books ≈ 1.44M characters ≈ 24 hours ≈ **$115 per pass, ~$290 with retakes**                                                                                                            |
| — lean set per language                        | 20 tales + 2 books ≈ 0.72M characters ≈ 12 hours ≈ **$58 per pass, ~$145 with retakes**                                                                                                             |
| — plan needed                                  | Pro $99/month (1.24M characters) or Scale $299/month (3.74M) while producing; a paid plan is required for commercial use. Downgrade between waves                                                   |
| Speech-to-text QA                              | $0.20/hour ≈ $5 per language                                                                                                                                                                        |
| **Human review (the real cost)**               | A native listener reading along needs about 1.5–2× the audio length: 18–24 hours for a lean set. At an assumed €25–35/hour that is **€450–850 per language**; a full set is double. Get real quotes |
| LLM (retelling, scripts, translation)          | ~$50–150/month during rollout                                                                                                                                                                       |
| Payment provider                               | §4.1                                                                                                                                                                                                |
| Email, domains, misc.                          | ~$0–20/month; domains ~$30/year                                                                                                                                                                     |
| Trademark (recommended before marketing spend) | EUIPO application from €850                                                                                                                                                                         |

**Per-language launch cost (lean set):** roughly **€600–1,000**, mostly review time. v1's "$1,000–3,000 for 10 languages" was the right order of magnitude for TTS alone but missed review entirely.

**Marginal cost per subscriber** remains ≈ €0 (audio is pre-generated, egress is free).

### 4.3 Break-even and scale

Fixed costs during rollout are about €160–440/month (Cloudflare, ElevenLabs plan, LLM, misc.).

|                                         | €2.00 monthly (v1) | Proposed mix (≈ €1.70 net/month) |
| --------------------------------------- | ------------------ | -------------------------------- |
| Subscribers to cover fixed costs        | ~150–400           | ~95–260                          |
| Net per month at 500 subscribers        | ~€550              | ~€850                            |
| Net per month at 2,000 subscribers      | ~€2,200            | ~€3,400                          |
| Subscribers needed for €5,000/month net | ~4,500             | ~3,000                           |

**This is a volume business.** If roughly 0.3–1% of monthly listeners subscribe (an assumption to be measured at gate G2, not a fact), 3,000 subscribers means 300,000 to 1 million monthly listeners across all languages. That is why §5 exists.

---

## 5. Growth and distribution (new)

No paid advertising until retention is measured. With ~€1.10–1.90 net per month, a subscriber is worth perhaps €10–25 over their lifetime, so acquisition must cost a few euros at most.

| Channel                         | What to do                                                                                                                                                                                                           | Why                                                                                                                                                              |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Podcast feed per language**   | Publish the free tales as a weekly show on Spotify, Apple Podcasts and others; each episode ends with "the full books are at fabaluna.com". Disclose AI narration in the show description                            | Children's audio is listened to in podcast apps. Storynory, Alma Studio and Tale Forge all run a free podcast alongside their product (`competitor-analysis.md`) |
| **SEO, realistically targeted** | Year one: skip English head terms. Target intent phrases (by length, age, "to listen", "calm") and the languages where results are weak. Do keyword research in each language **before** choosing its first 20 tales | A new domain will not outrank Storynory or Wikipedia for "Cinderella". It can rank for "bedtime story to listen to" searches in Finnish or Norwegian             |
| **Email**                       | Free account → weekly "new story" email; "tonight's story" on the home page                                                                                                                                          | Free audio without login builds no relationship; email is the only owned channel                                                                                 |
| **Hardware owners**             | A how-to page per player: put our MP3s on a Yoto card or Creative-Tonie. Take part in those communities as a user, not an advertiser                                                                                 | An installed base that already pays €10–15 per story                                                                                                             |
| **YouTube (test)**              | Five tales per language as audio with a still cover image; marked "made for kids", AI use disclosed. Measure click-through before doing more                                                                         | Our demand data is YouTube views. Expect reach, not ad revenue                                                                                                   |
| **Local press and partners**    | One story per market ("Finnish fairy tales as audio dramas, free"); free access for kindergartens and libraries                                                                                                      | Small-language media cover local-language launches; teachers recommend                                                                                           |

---

## 6. Architecture (Cloudflare-native)

```
                     ┌──────────────────────────── Cloudflare ─────────────────────────────┐
 Visitor ──► CDN/WAF │  Worker: Next.js via @opennextjs/cloudflare (static/ISR pages + API) │
                     │     ├─ /[lang]/stories/...   ISR pages: text, player, JSON-LD        │
                     │     ├─ /api/stream/[id]      entitlement check → streams private R2  │
                     │     ├─ /api/webhooks/[mor]   signature-verified, idempotent          │
                     │     ├─ /api/listen           batched listen events                   │
                     │     └─ /admin/*              Cloudflare Access + role check          │
                     │  D1: content, users, subscriptions, favorites, progress, listens     │
                     │  R2 public bucket  (audio.<domain>): free audio, covers — CDN cached │
                     │  R2 private bucket: paid audio, masters, segments, scripts           │
                     │  KV: config · Turnstile: signup/login/contact · rate limiting        │
                     └──────────────────────────────────────────────────────────────────────┘
 Content pipeline (stage 1: command-line tool on the owner's machine; later: Workflows + Container)
     LLM retell → review → LLM script → ElevenLabs → ffmpeg merge + loudness → STT check → R2 + D1
 External: ElevenLabs (speech, speech-to-text) · LLM (GLM / OpenRouter) · Paddle or Stripe · Resend (email)
```

### 6.1 Notes on the choices

- **@opennextjs/cloudflare** keeps standard Next.js (App Router, ISR, route handlers) on Workers and supports Next.js 15 and 16. ISR needs its cache configured (R2 incremental cache, revalidation queue, tag cache). The compressed Worker must stay under 10 MiB.
- **Paid audio is streamed by the Worker, not by signed URLs.** R2 presigned URLs work only on the `r2.cloudflarestorage.com` endpoint, not on a custom domain, and the WAF token alternative needs a Pro plan. The Worker checks the subscription, reads the private bucket through its binding, and answers `Range` requests (iOS requires them) with `Cache-Control: private`.
- **Free audio** is served from a public bucket on its own subdomain with long cache lifetimes.
- **The pipeline starts as a command-line tool**, not a Worker. ffmpeg is needed for merging and loudness, and it runs trivially on a laptop. The admin UI later calls the same code through Cloudflare Workflows and a Container (available on the Workers Paid plan). This removes v1's open question about ffmpeg.wasm and Fly.io.
- **Analytics:** Cloudflare Web Analytics (cookieless) plus first-party listen events. No persistent identifier is stored for anonymous visitors (§9), so return-rate metrics come from signed-in listeners.
- **Backups:** D1 Time Travel plus a scheduled export to R2. Masters and scripts in R2 are the source of truth for audio.

### 6.2 Data model (D1, sketch)

A tale is a story with exactly one chapter. That removes v1's two parallel structures.

```
users, sessions, accounts, verifications            (better-auth)
stories(id, type: tale|book, origin_lang, source_collection, pd_source_ref, pd_notes,
        age_min, age_max, free_chapters DEFAULT 1, status)
story_i18n(story_id, lang, slug, title, summary, about_md, seo_title, seo_desc,
           status: draft|beta_noindex|published, reviewed_by, reviewed_at)   UNIQUE(lang, slug)
chapters(id, story_id, number)
chapter_i18n(id, chapter_id, lang, title, text_md, script_json, est_minutes, status, text_version)
audio_assets(id, chapter_i18n_id, version, status: pending|generating|qa|ready|error,
             r2_key, duration_s, lufs, provider, model, cost_usd, timings_json)
voices(id, provider, provider_voice_id, lang, display_name, settings_json)
story_cast(story_id, lang, character, voice_id)      -- same character, same voice, every chapter
subscriptions(user_id, provider, provider_sub_id, plan, status, current_period_end, cancel_at)
webhook_events(provider, event_id UNIQUE, received_at, payload)              -- idempotency
favorites(user_id, story_id)
progress(user_id, chapter_id, position_s, updated_at)
listen_events(id, user_id NULL, chapter_id, lang, seconds, completed, created_at)  -- rolled up nightly
language_requests(lang, story_id, user_id, created_at)                       -- demand signal for §2.5
audit_log(user_id, action, entity, entity_id, created_at)
```

### 6.3 Key routes

```
/                                   language chooser → /en/
/en/                                home: tonight's story, featured, continue listening
/en/stories                         catalog (filters: tale/book, collection, length, age)
/en/stories/cinderella              tale: text + free player + "about this tale"
/en/stories/the-wizard-of-oz        book overview: description, episode list, free/paid markers
/en/stories/the-wizard-of-oz/2      episode: text + player (locked after the free chapters, with CTA)
/en/collections/brothers-grimm      collection hub
/de/geschichten/aschenputtel        localized slug (and optionally localized path segment)
/en/podcast.xml                     podcast feed of free tales
/account                            subscription, favorites, listening stats
/admin/...                          stories, translations review queue, audio jobs
```

Localized slugs are mandatory. Decide before launch whether the path segment (`stories`) is also localized, because changing URLs later is costly.

### 6.4 The player (bedtime-critical requirements)

Plays with the screen locked and shows lock-screen controls (Media Session API); sleep timer with fade-out; autoplay-next with a "stop after this episode" option; resumes where the listener stopped; dark bedtime mode; installable as a PWA; offline episodes for subscribers. Test on real iOS Safari and Android Chrome devices.

### 6.5 Technical spike (Stage 0, 2–3 days)

One deployed page that proves: ISR with on-demand revalidation through OpenNext; D1 read and write; better-auth magic link and Google sign-in; a payment-provider sandbox webhook updating a subscription row; `/api/stream` playing a private R2 file on an iPhone with the screen locked, including seeking; bundle size under the limit.

---

## 7. SEO and AI-discovery checklist

1. **Static/ISR pages** revalidated on publish; no client-only content; fast pages (text first, audio metadata preloaded but not the file, `next/image`, system fonts).
2. **URLs:** one .com, language subdirectories, localized slugs, stable forever. `hreflang` cluster per story among reviewed versions, `x-default → /en/`.
3. **Publish in reviewed batches.** Google's spam policy names "using generative AI tools to generate many pages without adding value" and automated translation as scaled content abuse. Our defence is real added value on each page (audio, the human-edited "about this tale" block, age guidance) and never bulk-publishing unreviewed pages.
4. **Editorial identity:** a named editor, an About page, an editorial policy page explaining how tales are retold and reviewed.
5. **Structured data** for understanding, not for rich results: JSON-LD `Audiobook`/`CreativeWork` (with `readBy`, `duration`, `inLanguage`), `BreadcrumbList`, `Organization`. Do not spend time on FAQ or HowTo markup: Google removed both rich results (FAQ on 2026-05-07).
6. **Full text on the audio page** in plain semantic HTML (accessibility, search, AI ingestion).
7. **AI assistants:** allow `GPTBot`, `ClaudeBot`, `PerplexityBot` and `Google-Extended` in robots.txt. `llms.txt` and per-story `.md` endpoints are cheap and may help other assistants, but Google has stated its Search ignores them, so they are optional.
8. **Sitemaps** per language with `lastmod`; submit to Google Search Console and Bing Webmaster Tools from day one. There is no audio sitemap format; the podcast feed (§5) is the audio discovery channel.
9. **Internal linking:** collection hubs (Grimm, Andersen, Oz series), "next episode", "similar tales".

---

## 8. Content pipeline and admin

```
1. Pick a tale from the catalog; fetch the PD source text; record the source reference
2. LLM retelling to the story bible (§2.3)                →  owner edits and approves the English master
3. Per language: localization sheet + LLM translation      →  review queue (text is published independently of audio)
4. LLM speaker script (narrator + characters, tones, pauses) using the story's cast sheet  →  edit lines
5. ElevenLabs generation → ffmpeg merge → loudness normalization → MP3 + segments to R2
6. Automatic QA: speech-to-text vs script, loudness, silence, duration                    →  flagged lines regenerated
7. Human listen-through → approve
8. AI cover image (square, the title in the image; per book episode too), checked against the trademark rules in catalog §7. Separate track, never blocks publishing (`add-story-covers`)
9. Publish per language (revalidates the page, adds to sitemap and podcast feed)
```

**Stage 1** is a command-line tool that performs steps 1–9 and writes to D1 and R2. It reuses the prompts, script format and per-line retry logic from the unejutumaa.ee plugin. **Stage 4** wraps the same code in the admin UI: script editor, per-line regeneration, review queues, per-language publish switches.

Roles: `owner` (everything), `editor` (content, no settings), `reviewer` (one language: read, listen, comment, approve).

---

## 9. Security, privacy and legal

**Security**

- Paid audio only through the Worker after a subscription check; the private bucket has no public access. Accept residual sharing: the content is public-domain and costs €2.
- `/admin` behind Cloudflare Access (free for small teams) **and** the in-app role check.
- Turnstile on signup, login and contact; rate limits on auth and stream endpoints.
- Webhooks: verify the signature, store the event ID, ignore repeats. Prices come from the server, never from the client.
- Security headers from `next.config` or middleware (`_headers` covers only static assets): HSTS, `frame-ancestors`, Referrer-Policy, and a CSP **without nonces** on public pages. A nonce-based CSP forces dynamic rendering and disables ISR; use it only on `/admin` and `/account`.
- Secrets in Worker bindings; least-privilege API tokens; spending alerts on ElevenLabs, the LLM provider and Cloudflare; audit log for admin actions.
- Dependency updates and CI (typecheck, lint, end-to-end smoke test) before payments go live.

**Privacy**

- Accounts are for adults. No child profiles, no child data, no third-party trackers, no advertising.
- No persistent identifier for anonymous visitors without consent. Resume position is stored locally as a function the user asked for.
- Because the content is aimed at children, get a one-off legal review of COPPA (US) and the UK children's code before marketing in those countries.
- Privacy policy, data in D1/R2 with EU jurisdiction where available, deletion on request.

**Legal**

- Terms, privacy policy, refund policy and an imprint (required for Germany) must be live before applying to the payment provider.
- EU AI Act transparency rules (Article 50) have applied since 2026-08-02. Keep the visible "narrated by AI voices" label and confirm with a lawyer that nothing more is required of us as the deployer.
- **AI-generated text and audio have weak or no copyright protection** (human authorship is required in the US and EU). Assume competitors can copy our retellings. The defensible assets are the brand, the human editorial layer, catalog depth, quality and distribution.
- ElevenLabs: commercial use requires a paid plan at generation time, and we must hold the rights to the input text (we do: our own retelling of a PD source). Confirm what happens to rights after a downgrade.
- Per-market PD exceptions: catalog §7.

---

## 10. Roadmap with gates

Durations assume one person working close to full time. The order matters more than the dates.

| Stage                 | Weeks | Deliverable                                                                                                                                                                                                                                                                                                    | Gate to continue                                                                                                                                         |
| --------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0 — Validate**      | 1–3   | Register fabaluna.com/.eu/.app. Audio spike: 3 tales + Oz episodes 1–5 in EN and DE; v4 vs v3; dialogue vs line-by-line; loudness chain; STT check. Listening test with 10–15 families per language. Landing page with price and pre-order. Technical spike (§6.5). Legal pages. Apply to the payment provider | **G0:** §3 rows 1–4 pass. If audio fails: change voices or model and retest. If willingness to pay fails: switch to the fallback in §2.2 before building |
| **1 — Free MVP (EN)** | 4–9   | Command-line pipeline. 12–15 tales + 2 books. Site, player (§6.4), SEO base, podcast feed, listen tracking, free accounts with favorites, weekly email                                                                                                                                                         | **G1** (4 weeks of data): ≥ 50% of tale plays completed; ≥ 30% of book listeners try chapter 2                                                           |
| **2 — Paywall**       | 10–12 | Catalog at 20 tales + 4–5 books. Checkout, webhooks, paid streaming, MP3 download, account page                                                                                                                                                                                                                | **G2:** ≥ 5% checkout starts per paywall view; ≥ 1% of monthly listeners paying; refunds and failed payments handled end to end                          |
| **3 — German**        | 13–17 | Localized German texts (Grimm from the originals), audio, keyword research, podcast feed, imprint                                                                                                                                                                                                              | **G3:** German converts at least as well as English                                                                                                      |
| **4 — Admin UI**      | 16–20 | Script editor, per-line regeneration, review queues, reviewer role, Workflows + Container pipeline                                                                                                                                                                                                             | —                                                                                                                                                        |
| **5 — Nordics + NL**  | 21+   | One language at a time, lean set, native reviewer, local classics, local press                                                                                                                                                                                                                                 | Per language: launch cost repaid within 6 months, otherwise pause the next one                                                                           |
| **6 — Scale**         | later | FR, RO; text-first ES/IT/PL; demand-led languages; restricted on-demand audio (Proposal D); read-along highlighting; personalization (learnings from unejutumaa.ee); print/PDF                                                                                                                                 | —                                                                                                                                                        |

The free site ships before the paywall on purpose: search indexing and podcast audiences take months to build, so that clock should start as early as possible.

---

## 11. KPIs

**North star:** weekly listening households (signed-in accounts with ≥ 3 completed episodes in a week).

| Area         | Metric                                                                                                          |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| Acquisition  | Listeners per channel (search, podcast, YouTube, email, direct), per language; indexed pages; podcast followers |
| Engagement   | Completion rate per episode; share of signed-in listeners returning within 7 days; replays per story            |
| Funnel       | Chapter 1 finished → chapter 2 attempted → checkout started → paid                                              |
| Revenue      | Paying subscribers, yearly/monthly mix, net revenue per subscriber, monthly churn, refunds                      |
| Per language | Launch cost (TTS + review) vs cumulative net revenue → payback months                                           |
| Quality      | Automatic QA flag rate; regeneration cost per finished minute; listener reports per 1,000 plays                 |

---

## 12. Risks

| Risk                                                        | Mitigation                                                                                                      |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Parents will not pay for classics that exist free elsewhere | Stage 0 price test; differentiation in §2.2; fallback to personalization as the paid layer                      |
| AI narration rejected as flat                               | Quality bar and blind test (§2.4); "audio drama" positioning; never publish an episode that failed QA           |
| Too little traffic                                          | §5 channels; small-language focus; the free site launches first                                                 |
| Google treats translated AI pages as scaled content abuse   | Reviewed batches only; unique human-edited block per page; `noindex` until reviewed                             |
| Subscribers leave after finishing the catalog               | Monthly publishing cadence; yearly plan as default; series (Oz sequels)                                         |
| Solo-owner bandwidth                                        | Gates stop work early when something fails; one language at a time; scope frozen until payments work end to end |
| Review quality in languages the owner does not speak        | Paid native reviewer per language; automatic STT check on 100% of audio                                         |
| ElevenLabs price, terms or quality change                   | Provider and model stored per asset; scripts and segments kept, so audio can be regenerated elsewhere           |
| Payment provider rejects or delays a new brand              | Apply as soon as the landing and legal pages are live; second provider quoted in parallel                       |
| Copycats (weak copyright on AI output)                      | Compete on brand, cadence, quality and distribution, not on the text                                            |
| Children's-privacy or PD mistake in one country             | Privacy design in §9; legal review before US/UK marketing; per-market checks from catalog §7                    |
| Name collision or trademark                                 | §13 item 1                                                                                                      |

---

## 13. Open items

1. **Brand — register today.** Recommendation stands: **Fabaluna → fabaluna.com** (_fabula_, fable + _luna_, moon). Re-checked 2026-11-26: fabaluna.com is still unregistered (Verisign RDAP returns "not found"). Pronounceable the same way in EN, DE, SV, NL, NO, DA, FI, FR and RO; no "th", no diacritics. Informal screening found no existing brand; file for formal EUIPO/USPTO clearance before spending on marketing. Rejected: Fabalita, Fabulella, Fabalio/Fabellio (conflicts or near-conflicts). **Action: register fabaluna.com, .eu and .app (~$30).**
2. **Owner confirmation of proposals A–D** (§1.2).
3. **Payment provider quotes:** Paddle under-$10 pricing; Stripe Managed Payments eligibility for an Estonian company and tax coverage in DE, the Nordics, NL, FR, RO, US and UK.
4. **ElevenLabs:** v4 vs v3 result from the spike; rights after plan downgrade; the per-request character limit for v4 (their documentation gives two different figures).
5. **LLM providers** for retelling and translation (GLM coding plan is available; OpenRouter for comparison). Test which model writes the best German and Finnish.
6. **Reviewers:** find and price a native listener for the first Nordic language before Stage 5 is scheduled.
7. **Legal review** (one session): AI Act labelling, COPPA/UK children's code, terms and refund wording.

---

## Appendix A — Facts verified on 2026-11-26

| Fact                                                                                                                                                                                                                                                                                                                            | Source                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| fabaluna.com unregistered                                                                                                                                                                                                                                                                                                       | rdap.verisign.com (404 for the domain)                                                       |
| Paddle: 5% + 50¢ per transaction; custom pricing under $10                                                                                                                                                                                                                                                                      | paddle.com/pricing                                                                           |
| Lemon Squeezy: sign-ups closed 2026-11-16, shutdown 2027-03-31; successor is Stripe Managed Payments (3.5% plus Stripe fees)                                                                                                                                                                                                    | docs.lemonsqueezy.com/migration                                                              |
| Stripe Managed Payments effective rate on EEA cards ≈ 5.7% + €0.25                                                                                                                                                                                                                                                              | tiun.io fee comparison (a competitor's blog — confirm with Stripe)                           |
| ElevenLabs: Eleven v4 is current, v3 "previous generation"; $0.08 per 1,000 characters for both; 90+ languages (v4) including every language in §2.5; Text to Dialogue on v4 and v3, ≤ 2,000 characters per request recommended; output is nondeterministic; commercial use needs a paid plan; Scribe speech-to-text $0.20/hour | elevenlabs.io/pricing/api, elevenlabs.io/docs (models, text-to-dialogue)                     |
| R2 presigned URLs do not work on custom domains; WAF token validation needs a Pro plan                                                                                                                                                                                                                                          | developers.cloudflare.com/r2/api/s3/presigned-urls                                           |
| Cloudflare Containers available on the Workers Paid plan                                                                                                                                                                                                                                                                        | developers.cloudflare.com/containers                                                         |
| @opennextjs/cloudflare supports Next.js 15/16, ISR; Worker limit 10 MiB compressed on the paid plan                                                                                                                                                                                                                             | opennext.js.org/cloudflare                                                                   |
| Nonce-based CSP requires dynamic rendering and disables ISR                                                                                                                                                                                                                                                                     | nextjs.org/docs/app/guides/content-security-policy                                           |
| Google spam policy on scaled content abuse (generative AI, automated translation)                                                                                                                                                                                                                                               | developers.google.com/search/docs/essentials/spam-policies                                   |
| FAQ rich results ended 2026-05-07 (HowTo earlier); Google Search does not use llms.txt                                                                                                                                                                                                                                          | Google Search Central changelog, as reported by several SEO publications — secondary sources |
| EU AI Act Article 50 applies from 2026-08-02                                                                                                                                                                                                                                                                                    | EU Commission FAQ and law-firm summaries — secondary sources                                 |

Not verified, stated from general knowledge or as assumptions: LibriVox/Spotify availability of specific titles per language; reviewer hourly rates; the 0.3–1% listener-to-subscriber range; subscriber lifetime value.
