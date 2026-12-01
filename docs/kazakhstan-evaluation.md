# Kazakhstan — evaluation (ertegiler.kz question)

**Date:** 2026-11-30 · **Question:** Should Fabaluna compete with ertegiler.kz in Kazakhstan? (The owner's prompt cited "66% of Kazakhstan parents will read books to their children.") · **Method:** 4 parallel research agents — (1) what the repo's strategy docs say about language expansion, (2) ertegiler.kz competitor profile, (3) Kazakhstan market/copyright/payments/legal facts, (4) Kazakh voice/LLM feasibility — plus repo-doc verification. **Decision: not pursued.** Kazakh is a demand-led Stage 6 candidate; see the revisit criteria in §7.

## 1. Verdict in one paragraph

**Not now — and not framed as "competing with ertegiler.kz".** The market opportunity in Kazakh bedtime audio is real, but entering today would (a) skip the roadmap's own gates (G1 launch → G2 paywall → G3 German; demand-led languages are Stage 6, "not planned in detail until G3"), (b) forfeit the larger-current half of the Kazakh market because **Russian is contractually banned** (`openspec/specs/localization/spec.md:11`: "Estonian and Russian MUST NOT be offered" — sanctions/monetization-based, while 64% of Kazakhstani students still read in Russian), (c) require voice-pipeline work that hasn't been validated (no Kazakh in ElevenLabs multilingual_v2), and (d) step into a personal-data localization regime that conflicts with the D1 account layer. ertegiler.kz itself is a weak-to-moderate local incumbent — not a threat to the EN-first roadmap, and a potential licensing partner if Kazakh ever launches.

## 2. The statistic — corrected

**The "66%" figure is unsourced — do not use it.** Searches in Kazakh, Russian and English (UNICEF Kazakhstan, Bureau of National Statistics, reading programs, press) found no such survey; the "66" that exists in Kazakhstan is the 66-day "Reading Nation" school marathon (and a pre-2020 study found 67% of children read daily/several×/week — possibly the garble's origin). Verified replacements (MICS 2024, Bureau of National Statistics + UNICEF, fieldwork 2024):

| Statistic                                                   | Figure                               |
| ----------------------------------------------------------- | ------------------------------------ |
| Children 7–14 who read or are read to at home               | **84.7%** (urban 87.0%, rural 81.6%) |
| Children 7–14 with 3+ books at home                         | 61.7%                                |
| Children under 5 with 3+ children's books at home           | **39.2%** (rural 27.5%)              |
| Children 2–4 with 4+ stimulating adult activities in 3 days | 77.5%                                |

The bedtime-audio gap argument survives — the honest version is "84.7% of school-age children are read to or read at home, but only 39% of under-5s have children's books at home".

## 3. Language reality (why Kazakh-only entry is small and slow)

- Schools are tipping to Kazakh: 62.7% of schools are Kazakh-medium; **>70% of 2026 first-graders chose Kazakh-medium instruction**; >51% of Almaty schoolchildren study in the state language.
- But **reading is still majority-Russian**: 64% of students read books in Russian vs 33% in Kazakh (ENU Astana 2023, _Publishing Research Quarterly_) — and Russian versions are banned by the product contract.
- The Kazakh children's-content shortage is real and documented: Kazakh-language books ≈10% of national output (up from ~1% in 2000); publishers describe missing "critical mass … for sufficient high-quality literature" (Times of Central Asia, 2026-01-23).
- Script: **Cyrillic** — Kazakhstan's Latin-transition deadlines were removed in September 2026; families reading to children read Cyrillic Kazakh (42 letters). Keep strings transliteration-friendly for a possible future Latin edition.

## 4. ertegiler.kz — competitor profile (the name behind the question)

- **What it is:** freemium Kazakh-language children's tale platform (~400 tales, 334 audio versions, 3 languages incl. RU/EN UI): Kazakh/Russian folk tales + Grimm/Andersen classics + in-house originals + AI-personalized tales; text reader, TTS audio, human-narrator audio (paid), in-house cartoons, 132 gamified Kazakh-language lessons, quizzes.
- **Who:** a two-person family project — Adilbek Tumenbayev and Guljaz Muslimankulova, Kazakhstani developers living in Berlin; domain registrant "Private Person"; no registered company found. Domain registered 2020.
- **Scale:** ~54.2K unique visitors/month, 206K page views, 80% smartphone, 85% Kazakhstan (self-reported Yandex Metrica, Sep–Oct 2026, in their media kit); ~60K families/month and 6K registered accounts (owner-sourced, Turkystan.kz 2026-11-20); mobile app (Oct 2026) at 1K+ downloads / 21 reviews on Google Play; iOS app has too few ratings to display.
- **Business model:** free web tier (3 tales/day anonymous, TTS audio with 30-s previews); premium = human narrator audio + lessons + AI-personalized tales at **990 ₸/month (~€1.7)**, 7-day trial 390 ₸, year 7,990 ₸; one-off AI products (2,990 ₸ personalized book/video); **manual Kaspi transfer + receipt upload** on web, RevenueCat IAP in apps; B2B media kit (75,000–425,000 ₸ packages) incl. **API licensing of the tale library**.
- **Position:** SEO champion in Kazakh tale search (#1–3 in Yandex for the core queries, ~14.5% niche visibility per third-party domain analysis); monetizes the "real voice, not a robot" frame (TTS free / human narration paid).
- **Bottom line:** real but small; agile (weekly app updates) but bus-factor-1, no visible funding. **A weak-to-moderate competitor — no threat to the EN-first roadmap.** If a Kazakh launch ever happens, **partnership/whitelabel (they sell API licensing) plausibly beats out-competing them** in Kazakh tale SEO.

## 5. Voice/LLM feasibility for Kazakh — today: not ready

| Component                                                        | Kazakh (kk)                                                                                                                                     | Note                                                                                                                                                         |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ElevenLabs multilingual_v2 (the pipeline's line-by-line default) | ❌ not supported                                                                                                                                | 29 languages; only Turkic entry is Turkish                                                                                                                   |
| ElevenLabs eleven_v3 / v4                                        | ✅ listed (74 / 90+ languages)                                                                                                                  | **No published Kazakh quality data**; comparable low-resource languages rate tier C–D in third-party native-speaker tests                                    |
| ElevenLabs Scribe (QA STT)                                       | ✅ supported                                                                                                                                    | Kazakh tier ">5–≤10% WER" (v2); v1 measured 8.2% on FLEURS → **the pipeline's WER ≤ 2% gate needs a kk-specific recalibration**                              |
| LLM retelling (GPT-class)                                        | ⚠️ weaker than EN/RU                                                                                                                            | KazMMLU (ACL 2025): GPT-4o 76.6% in Kazakh (top tier, with DeepSeek V3) but generative tasks weakest; "models perform much better in Russian than in Kazakh" |
| Alternatives                                                     | Azure kk-KZ (2 neural voices: Aigul, Daulet); geko/Tokay (Kazakh-first API, ~$0.04/1k chars); ISSAI KazakhTTS2/KazEmoTTS (CC BY 4.0, self-host) | No multi-voice story quality without ElevenLabs                                                                                                              |

Cost per character is language-independent (v3 = multilingual_v2 = $0.08/1k chars), so the measured **$0.076/finished-minute** carries over — the blocker is quality evidence, not price. Everything above resolves only through a **paid sandbox test**: v3/v4 Kazakh listening test on children's Cyrillic literary text, library-voice availability for kk, Scribe v3's real WER on mastered kk audio, and a gpt-4.1 retell round-trip through a native reader.

## 6. Commerce, copyright, law

- **Paddle sells into Kazakhstan** (200+ countries; Paddle's tax page lists **KZ 16% VAT, B2C** — MoR remits). **Kaspi cards work** (co-badged Visa/MC with 3DS; Kaspi holds 79% top-of-mind payment share). Frictions: **no tenge checkout currency** (USD/EUR display + bank FX margin), no Kaspi Pay/local rails; price anchor is Yandex Plus at 1,499–1,999 ₸ (~$3–4) all-in.
- **Public domain is clean:** KZ copyright is life + 70 (matches EU), folklore explicitly unprotected; Altynsarin (d. 1889), Valikhanov (d. 1865), Abai (d. 1904), Baitursynuly (d. 1937) all PD; Auezov (d. 1961 → 2032) not yet. **Translation trap:** existing Kazakh/Russian translations and modern retellings carry fresh copyright — fresh retellings/translations (Fabaluna's model) are expressly lawful (KZ law Art. 12). The verified catalog (`docs/public-domain-stories-catalog.md`) has **no Kazakh section** — one would need its own copyright screen.
- **AI law:** Law 230-VIII in force **2026-01-18** — disclosure of AI-produced services; machine-readable marking of synthetic voice pending a ministerial standard. The existing "Narrated by AI voices" label satisfies the substance; render it in Kazakh for KZ traffic.
- **The structural blocker — personal-data localization:** Law 94-V Art. 12(2) requires **personal data of individuals to be stored in a database located in Kazakhstan**; no approved SCCs exist (as of Nov 2026); 2026 reforms raise fines. The D1/better-auth account layer (favorites, progress, listen events) is legally exposed for any Kazakh sign-up. **A no-account free pilot (public pages + audio only) is the clean wedge** while the pending localization-relief decree is monitored.

## 7. Revisit criteria (the demand-led track, Stage 6)

Kazakh re-enters consideration only when **all four** hold — then as a `launch-language-kk` change on the Stage 5 checklist (20 tales + 2 books + 3–5 Kazakh local classics, Cyrillic, AI disclosure in Kazakh, no-account posture until localization resolves):

1. **Measured demand:** the "Language demand signal" requirement (`openspec/specs/localization/spec.md:99` — binding, **not yet implemented**) passes the threshold for kk.
2. **A contracted native Kazakh reviewer** (Decision C; owner listens to EN/DE only).
3. **The sandbox passes:** eleven_v3/v4 Kazakh narration quality + a recalibrated kk QA gate + a native-reviewed gpt-4.1 retell.
4. **Legal posture resolved:** the data-localization relief decree adopted (or a deliberate no-account pilot design accepted), and the German roadmap (G2/G3) unblocked.

Cheap enabling step now: implement the Language demand signal requirement when convenient — it starts measuring Kazakh (and every other unserved language) for free. No other action is warranted; in particular, no pipeline or catalog work for kk before the gates.

## 8. Sources

- **Repo:** `openspec/specs/localization/spec.md:11` (RU/ET ban), `:99` (demand signal); `docs/language-priority-analysis.md` (method, waves, RU "not serviceable"); `docs/new-site-plan.md` §2.5 (demand-led row); `docs/implementation-plan.md` §10 (gates); `docs/public-domain-stories-catalog.md` (no Kazakh section; §7 method).
- **Statistics:** MICS 2024 Survey Findings Report (Bureau of National Statistics + UNICEF) — stat.gov.kz early-grade-learning PDF; mics.ipums.org report PDF; "Reading Nation" marathon (egemen.kz); ENU reading-language study via Times of Central Asia 2026-01-23; language-policy figures via Tengrinews/365info/RSC Almaty; publisher quotes via Times of Central Asia.
- **ertegiler.kz:** site + /en/business (self-reported Metrica data, B2B packages); Google Play listing kz.ertegiler.app; App Store id6836762740; RDAP nic.kz; Turkystan.kz 2026-11-20 profile; Youth.kz 2026-01-07 interview; goserp.ru domain visibility analysis.
- **Feasibility:** ElevenLabs docs (multilingual_v2 29-language list; v3/v4 language lists; Scribe tiers; Kazakh landing page 8.2% FLEURS); ThePlanetTools native-speaker matrix 2026; KazMMLU (ACL 2025, MBZUAI); SIGTURK 2024; Azure Speech kk-KZ voice catalog; geko/Tokay; ISSAI KazakhTTS2/KazEmoTTS licensing; Tengrinews/kursiv.media on the Latin-transition cancellation (2026-09).
- **Commerce/law:** Paddle supported countries + tax page (KZ 16% VAT); Kaspi SEC Form 20-F (payments share); KZ Copyright Law 6-I (1996) Art. 28/12 via adilet.zan.kz; Law 230-VIII on AI (in force 2026-01-18) via akorda.kz/adilet; Law 94-V Art. 12(2) + 2026 reforms via Esplora Legal/DLA Piper/Baker McKenzie summaries; Law 169-VI age rating via zakonpravo.kz.
