# Pipeline CLI — first real title (task 6.3, 2026-11-27)

Evidence for `openspec/changes/add-pipeline-cli/` task 6.3: The Three Little Pigs
(Jacobs, _English Fairy Tales_ 1890 — folk tale, so the null-author path is
exercised) taken **end to end on staging** by `pnpm pipeline`, producing the
model × mode comparison, cost per finished minute and QA observations that
`add-audio-pipeline-spike` (C02) owed the repository. This report absorbs C02.

## The run

| Step             | Command                                                             | Result                                                                                                                                                                                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| source           | `source the-three-little-pigs --file …`                             | 970 words of authentic Jacobs (Wikisource transclusions; Gutenberg was in maintenance — `--file` added for pre-downloaded sources), story `01M8F52JZ65BWM62QA9P1ST16G` in draft, provenance recorded                                                                                                                         |
| retell           | `retell --lang en` (OpenRouter, `openai/gpt-4.1`)                   | draft **722 words → flagged OUTSIDE 900–1400** (the length gate working); expanded/edited to 922 words; the LLM draft kept Jacobs' 14-word refrain verbatim → **similarity gate flagged it** (≥ 8 consecutive identical words) — reworded to the modern folk form before apply                                               |
| retell --apply   | `--edited-by "The Fabaluna Editors"`                                | similarity **clean**, editor + about block (141 words) written, `text_version` → 2                                                                                                                                                                                                                                           |
| script           | `script --chapter 1` → `--apply`                                    | 50 lines — Narrator 32 / Pig 8 / Wolf 10 (George / Laura / Roger from the owner's ElevenLabs library), all calm tones, pauses ≤ 4.2 s; validated by the script schema at generation AND apply; `text_version` → 3, retained at `pipeline/the-three-little-pigs/en/script.ch1.v3.json`                                        |
| voice (line)     | `voice --chapter 1`                                                 | **50/50 generated, 0 failed, 0 retries needed**, 53 s wall — segments retained                                                                                                                                                                                                                                               |
| voice (dialogue) | `voice --mode dialogue`                                             | first run: **all chunks failed — `eleven_multilingual_v2` does not support the dialogue endpoint** (provider-verified; retried 3× each, $0 charged). Fixed with a dedicated `ELEVENLABS_DIALOGUE_MODEL` (`eleven_v3`): 3 chunks ≤ 2,000 chars with `previous_request_ids`, **$0.3976**, 105 s wall — retained for comparison |
| master           | `master --chapter 1`                                                | concat (pauses ≤ 5 s, per-speaker gain) → fade-before-normalize → two-pass loudnorm → **MP3 CBR 96k mono 44.1 kHz: 5 min 29 s, 3.8 MB**, 50 line timings parsed into the manifest                                                                                                                                            |
| qa               | `qa --chapter 1`                                                    | first run **FAILED** (see "QA findings"); after two comparison fixes: **WER 0.7%, 0 missing sentences, −16.7 LUFS / −1.56 dBTP — PASSED**                                                                                                                                                                                    |
| publish          | `publish --dry-run` → `publish --edited-by … --approved-by unemati` | dry-run refused with exactly one gate (audio-signoff) — then: D1 written, master placed **public + private** (free chapter), `story:<id>`/`catalog:<lang>`/`lang:<lang>` purged, sitemap rode the dynamic route                                                                                                              |

Live verification: `https://staging.fabaluna.com/en/stories/the-three-little-pigs`
serves 200 with the player, "Edited by The Fabaluna Editors" + "Narrated by AI
voices", JSON-LD Audiobook **without an `author` field** (folk tale — the
null-author path), `readBy` disclosure, `PT5M29S`; free stream
**302 → public URL → 200 audio/mpeg → range 206**; sitemap lists the slug with
zero publish-side sitemap work. `audio_assets`: version 1, ready,
`lufs = −16.72` (the measured value), provider/model/approved_by recorded,
`cost_micros_usd = 912,883` (summed production cost).

## Model × mode comparison (the absorbed C02 evidence)

|                            | **Line-by-line** (`eleven_multilingual_v2`) | **Text-to-Dialogue** (`eleven_v3`)                                       |
| -------------------------- | ------------------------------------------- | ------------------------------------------------------------------------ |
| Requests                   | 50 (one per line)                           | 3 chunks (≤ 2,000 chars) + `previous_request_ids`                        |
| Characters                 | 4,970                                       | 4,970                                                                    |
| Cost (list $0.08/1k chars) | **$0.3976**                                 | **$0.3976** — identical per character, as the pricing research predicted |
| Wall time                  | **53 s**                                    | 105 s                                                                    |
| Retries/failures           | 0                                           | 0 (after the model fix)                                                  |
| Continuity                 | per-line tone settings                      | `previous_request_ids` prosodic carry-over                               |
| Verdict                    | **published** (mastered + QA'd + approved)  | retained as the comparison artifact                                      |

**Reading:** dialogue mode costs the same at list rates and carries prosodic
continuity across lines, at 2× wall time and with a model constraint
(`multilingual_v2` unsupported — `eleven_v3` only, whose dictionary support
differs and whose beta-status output rights need checking before commercial
use). Line-by-line remains the production default: simpler failure isolation
(one line redo = one request), proven format, faster. Revisit dialogue for
multi-character books where inter-line prosody matters.

## Cost per finished minute

| Item                                                        | USD                                                                                                       |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| TTS, line mode (4,970 chars × $0.08/1k)                     | $0.398                                                                                                    |
| Scribe QA (329 s × $0.20/h)                                 | $0.018                                                                                                    |
| Mastering, D1/R2/revalidate (ffmpeg, laptop)                | $0                                                                                                        |
| **Audio production total / 5.48 finished minutes**          | **$0.416 → $0.076 per finished minute**                                                                   |
| LLM retell + script (gpt-4.1 via OpenRouter)                | ≈ $0.05–0.10 per title (exact on the OpenRouter usage page)                                               |
| Dialogue-mode comparison experiment (not part of the asset) | $0.398                                                                                                    |
| Session total recorded by the pipeline (`status`)           | **$1.31** (mixed rates: early voice run captured at the pre-corrected $0.18/1k; normalized spend ≈ $0.90) |

**A 30-episode first catalog** (≈ 255k chars fresh, +25% redo/QA overhead
≈ 319k chars) ≈ **$26 of TTS+QA** on Creator — matching the pricing research in
the owner runbook.

## QA findings (the flag rate, honestly)

- Episode WER 0.7% (tolerance ≤ 2%) — **zero genuine skips**: every script word
  was spoken.
- The first qa run failed with 6 "missing sentences" that were ALL comparison
  artifacts, not TTS defects: Scribe rendered numbers as digits ("6 o'clock"),
  split compounds ("goodnight" → "good night", "potful" → "pot full") and
  respelled the yell ("YEOWCH" → "Yowch"). Fixed in the comparison layer:
  `numbersFormat: "words"` on the Scribe request, and the missing-sentence
  check is now a word-level Levenshtein **alignment** — substitutions count in
  the episode WER gate; only sentences with ≥ half their words DELETED flag as
  skipped (unit-pinned for all three artifact classes).
- Loudness: the fade-before-normalize mastering chain landed −16.7 LUFS on the
  first try (tolerance ±1 LU), TP −1.56 dBTP ≤ −1.5.
- **QA flag rate for genuine narration defects: 0/50 lines.** The gates that
  DID catch real issues this run: the tale-length flag (722 → 922 words), the
  similarity flag (14-word verbatim refrain), the script calm/cast validation
  (passed), the publish gates (sign-off), and the dialogue model constraint.

## Provider constraints verified live (2026-11-27)

1. **EU data residency is Enterprise-only** — `ELEVENLABS_EU_HOST` defaults to
   `false` (the `eu.residency` host rejects Creator/Pro keys).
2. **`eleven_multilingual_v2` does not support Text-to-Dialogue** —
   `ELEVENLABS_DIALOGUE_MODEL` (`eleven_v3`) is a separate config key.
3. **`scribe_v1` is deprecated** — QA uses `scribe_v3`; `numbersFormat`
   matters for script alignment.
4. **Pronunciation dictionaries on `multilingual_v2` honour alias tags only**
   (phoneme/IPA need v4-class models) — no dictionary was needed for this tale.
5. **API keys are scope-checked per endpoint** — TTS worked while Scribe was
   missing `speech_to_text`; the runbook's recipe lists the five scopes.
6. **The D1 REST `/query` endpoint rejects top-level arrays** — batches run as
   sequential parameterized statements (design decision 1 amended; error
   bodies surfaced raw).
7. **`story_i18n` has no `updated_at`** — the apply/localize writes were
   corrected; freshness rides `stories.updated_at`.
8. **Publish idempotency** — re-publishing the same master reuses the version
   (master key recorded in the manifest); `audio_assets.cost_micros_usd` sums
   script + voice + master + qa.

## Owner-loop notes

- The retell draft needed a human pass for length and the refrain decision —
  the pipeline's length flags made the shortfall visible before apply, and the
  owner (unemati) approved the final text and listened to the master before
  sign-off.
- Remaining open items deferred by design: covers (§7.10, later), German
  localization (C17/C18 — the `localize` machinery exists), podcast feed
  (C09), on-demand audio (Stage 6).

Run date: 2026-11-27 · Commits `6a9c513`…`eea98ad` · Pipeline state: staging
private bucket `pipeline/the-three-little-pigs/en/manifest.json`

## Postscript — the published audio was SILENT through the player (fixed 2026-11-27)

The "Live verification" above was HTTP-level only (302 → 200 audio/mpeg →
range 206): it proved the bytes were served, not that anyone could hear them.
Played through the site, chapter 1 was silent — the master itself was healthy
(mean −17.2 dB measured on the served file), but the player routes the
`<audio>` element through a Web Audio gain node and the stream redirects to
the cross-origin r2.dev bucket, which sent no CORS headers. Non-CORS-approved
cross-origin media outputs **spec-mandated silence** through a media source
node. The local e2e never caught it: its fixture is served same-origin, the
one configuration where the graph passes audio. Owner-confirmed 2026-11-27:
same bytes audible on the same-origin local preview, silent on staging.

Fix (same day): `crossOrigin="anonymous"` on the player's `<audio>` element +
a CORS policy on both public buckets (origins, GET/HEAD, `range`) — see
`docs/owner-runbook.md` §Public-bucket CORS policy and the e2e guard
`the audio element fetches media in CORS mode`. Any future audibility claim
must come from a real play through the staging page, not HTTP status codes.

## Model move — gpt-4.1 → GPT-6 (2026-11-28)

The LLM choice moved to OpenAI's current family, with per-step models and an
explicit reasoning effort (config `LLM_MODEL_RETELL`/`LLM_MODEL_LOCALIZE`/
`LLM_MODEL_SCRIPT` + `LLM_REASONING_EFFORT`; the seam sends `reasoning_effort`
only when set). Verified live against OpenRouter before the swap: both slugs
resolve (`openai/gpt-6-luna`, `openai/gpt-6.2-sol`), `reasoning_effort: low`
is accepted, `json_object` mode works, usage reports (tiny prompts, fractions
of a cent).

**Config:** retell + localize → `gpt-6.2-sol` (near-Astra prose/translation at
$2/$10 per M), script → `gpt-6-luna` ($0.10/$0.50 — the mechanical step),
effort `low` everywhere. Pricing table rates are per-model now
(`priceLlmUsage`; exact-micro unit tests pin them), and the three LLM steps
LEDGER their generation cost for the first time (`retell:generation`,
`script:ch<N>:generation`, `localize:<lang>:generation` items) — previously
LLM spend was invisible to `status`.

**A/B on the pigs source, same gates** (fresh Sol draft vs the applied
gpt-4.1 draft):

| gate                  | gpt-4.1 raw draft                                        | gpt-6.2 Sol draft (low)                          |
| --------------------- | -------------------------------------------------------- | ------------------------------------------------ |
| tale length           | **722 → OUTSIDE 900–1400** (flag; owner expanded to 922) | **1038, within range on the first draft**        |
| similarity (≥8 words) | flagged (verbatim 14-word refrain; owner reworded)       | clean, first draft                               |
| about block           | 141 words                                                | 117 words                                        |
| ledgered cost         | unledgered (est. ≈ $0.05–0.10/title)                     | **$0.021 ledgered** (manifest $1.3110 → $1.3310) |

Reading: Sol's first draft passes both gates unattended — the two mandatory
owner edits this title needed (length expansion, refrain rewording) no longer
look forced. Prose QUALITY (calm tone, faithful retelling, the title itself —
Sol chose "…and the House That Held") is still the owner's human pass; the
gates only prove structure. The applied gpt-4.1 draft was restored untouched
after the A/B; the staging manifest's +$0.021 is real, ledgered spend.

Config seam: `LLM_MODEL` stays the fallback; a model swap is now three env
lines, no code. Next title inherits the new models automatically.

**Model update (2026-11-28):** the narration model moved to **`eleven_v4`** —
the owner's quality call ("much better, not like AI voice"), live-smoked
through the provider seam first: line TTS and the dialogue endpoint both
accept `eleven_v4` with our `mp3_44100_192` format and voice settings (audible
sample: 5.15 s, −23.5 dB mean). The comparison above stays as recorded
history. Functional upgrade: v4 honours dictionary **phoneme** tags (and
non-English IPA requires v4-class models), where `multilingual_v2` honoured
alias tags only. New caveat: v4 interprets `[bracketed]` inline audio tags —
script text must not contain brackets. The plan's open question about v4's
per-request character limit is answered: 100,000 via the API. Config defaults
and `.env.pipeline.example` updated; the pigs staging audio above was produced
by `multilingual_v2` and stays until the owner chooses to re-voice it.

**Postscript (2026-11-30): the listen experiment and the dialogue default.**
Four renders of the same pigs script — line vs dialogue mode across
v2/v3/v4 — were produced for the owner's blind listen (total experiment cost
$0.7952; durations comparable on v4: 5:29 line vs 5:36 dialogue). The
verdict: the **single-request Text-to-Dialogue render on `eleven_v4`**
(4,970 chars, one request, first try, $0.3976) is the best-sounding
narration — dialogue mode is one continuous performed scene, which per-line
generation cannot reproduce. Staging was restored to its pre-experiment
state afterwards, sha256-verified; the byte-exact experiment backup (its
manifest carries the 3-chunk 2,000-budget dialogue render whose
per-character cost matches the single-request render exactly) lives at
`~/fabaluna-ab-archive-2026-11-30/` and the listen files at
`/tmp/fabaluna-listen-v4/`. That verdict became
`add-dialogue-voice-default`: dialogue is now the `voice` step's default,
the chunk budget is configuration (`ELEVENLABS_DIALOGUE_CHUNK_CHARS`), and
the staged verification of the new default (including the first dialogue-mode
QA pass and its true-peak lesson) is recorded in
`docs/spikes/dialogue-default-verification.md`.
