# Owner runbook — unblocking Stage 0

**Status: completed 2026-11-27 — all phases executed; kept as a record.**

**Date:** 2026-11-26 · **Audience:** the owner · **Context:** `add-platform-foundation` is implemented, validated and audited locally (see `stage-0-technical-spike.md`). Everything that remains needs accounts, credentials, a pushed repository and real devices — none of it needs code changes.

**Your total time: ~45–60 minutes of clicks, spread over two sessions.** Session 1 = Phase 1 (accounts) + the decision confirmations. Session 2 = ~15 minutes of device testing, after staging is green.

---

## Phase 0 — Decisions (10 minutes; only F blocks work in flight)

Confirm or reject — a one-line reply each is enough:

| #   | Decision                                                                                  | Needed by                   | Recommendation in the docs                          |
| --- | ----------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------- |
| A   | Pricing: €24/year + €2.99/month default vs flat €2/month                                  | `add-validation-landing`    | Yearly-first (better net per subscriber)            |
| B   | Payment provider: Paddle vs Stripe Managed Payments (get quotes; Lemon Squeezy is closed) | `add-subscription-checkout` | Decide after quotes; Paddle sandbox already works   |
| C   | Drop "50+ languages"; add a language only with measured demand **and** a native reviewer  | Stage 1+                    | Accept                                              |
| D   | On-demand audio: tales only, signed-in, spending-capped, deferred to Stage 6              | Stage 6                     | Accept                                              |
| E   | Localize URL path segments (`/de/geschichten/…`) vs keep `/de/stories/…`                  | `add-story-pages`           | Localize (validated route param, no middleware)     |
| F   | Git host + CI = GitHub private repo + GitHub Actions                                      | **now (this change)**       | GitHub — Phase 1.2 below executes it                |
| G   | How test families pre-pay if no provider account is approved yet                          | `add-validation-landing`    | Paid waitlist via whichever provider approves first |

---

## Phase 1 — Accounts and credentials (tasks 1.1–1.6)

### 1.1 Cloudflare account + Workers Paid (`wrangler login`) — ~10 min

1. Sign in (or sign up) at **https://dash.cloudflare.com**.
2. Billing → Plans → **Workers Paid** (~$5/month). Required for: D1, R2, Durable Objects (the queue), and the 10 MiB bundle limit the budget assumes.
3. On the dev machine run:

   ```sh
   pnpm exec wrangler login     # browser opens; authorize
   pnpm exec wrangler whoami    # should print your account name + account id
   ```

4. **Tell me:** "wrangler login done". From here on I run every `wrangler` command (creating staging D1/buckets, deploying, migrations, seeding, verifying).

### 1.2 GitHub repository + push (task 1.2) + CI secrets — ~10 min

1. Create a **private** repository (e.g. `fabaluna`) — **empty**, no README/license (the local repo already has history and 53 tasks of uncommitted work).
2. Either paste me the repo URL and say **"commit and push"** (I make the first commit and push `main`), or run it yourself:

   ```sh
   git remote add origin git@github.com:<you>/fabaluna.git
   git add -A && git commit -m "Stage 0: platform foundation (add-platform-foundation)"
   git push -u origin main
   ```

3. Create the CI token: dash.cloudflare.com → top-right **My Profile → API Tokens → Create Token** → template **"Edit Cloudflare Workers"**, then **add two permissions**: **D1 → Edit** and **R2 → Edit**; Account Resources → your account. The token is shown **once**.
4. Repo → **Settings → Secrets and variables → Actions → New repository secret**, twice:
   - `CLOUDFLARE_API_TOKEN` = the token from step 3
   - `CLOUDFLARE_ACCOUNT_ID` = the id from `wrangler whoami` (or the dashboard's right sidebar)

### 1.3 Resend account + API key (task 1.3) — ~5 min

1. **https://resend.com** → sign up → **API Keys → Create API Key** → starts `re_…` (shown once).
2. Sender address: until a domain is verified, Resend's test sender `onboarding@resend.dev` delivers **only to your own account email** — exactly enough for staging sign-in testing. Domain verification (DNS records) can wait until pre-production; magic-link emails to arbitrary addresses need it.

### 1.4 Google OAuth client (task 1.4) — ~10 min

1. **https://console.cloud.google.com** → create a project (e.g. `fabaluna`).
2. **APIs & Services → OAuth consent screen** → User type **External** → app name + your support email → save. Under **Test users**, add your own address (required while the consent screen is in testing mode).
3. **Credentials → Create credentials → OAuth client ID → Web application**:
   - Authorized redirect URI #1: `http://localhost:3000/api/auth/callback/google`
   - URI #2 — add after staging exists (the client stays editable any time):
     `https://fabaluna-web-staging.<your-subdomain>.workers.dev/api/auth/callback/google`
     (the exact subdomain is visible after the first staging deploy; I'll confirm it to you)
4. Record the **Client ID** (`….apps.googleusercontent.com`) and the **Client secret**.

### 1.5 Paddle sandbox account + API key (task 1.5) — ~5 min

1. **https://www.paddle.com** → sign up → the **sandbox** environment (dashboard: **https://sandbox-v2.paddle.com**).
2. **Developer tools → API keys** → generate a sandbox API key.
3. Deliberately **not yet**: the webhook notification destination and its signing secret (`PADDLE_WEBHOOK_SECRET`) are task 8.6 — the destination URL must be your real staging URL, which doesn't exist until I deploy. I'll give you the two-click walkthrough when staging is up.

### 1.6 Allowlist decision (task 1.6) — ~2 min

Decide which addresses may sign in on **staging** and later on **production** — a comma-separated list, e.g. `you@example.com,partner@example.com`. Fail-safe: an empty/missing list refuses everyone. Nothing to do in the repo; it becomes a per-environment secret.

### What NOT to do

- **Do not set `ALLOW_INDEXING`** anywhere — absent = every response `noindex` (fail-safe by design; only `launch-free-mvp` sets it, production only).
- **Do not put secrets into `wrangler.jsonc`** — secrets are per-environment via `wrangler secret put`.
- **Do not create production resources yet** — production is task 11.x, only after staging is verified green.

---

## Phase 2 — Hand me one message

Paste me (or say "give me the script" — see the note below):

1. "wrangler login done" (and confirm Workers Paid is active)
2. GitHub repo URL — and whether I should commit + push
3. Resend API key, and confirm `EMAIL_FROM=onboarding@resend.dev`
4. Google client ID + client secret
5. Paddle sandbox API key
6. Your allowlist addresses (staging; production can differ later)

> **Secrets-hygiene alternative:** I can hand you a fill-in script instead and you run the `pnpm exec wrangler secret put … --env staging` commands yourself in your own terminal, so the API keys never enter this chat. Say which you prefer.

---

## Phase 3 — What I do after that (no owner time)

Runs automatically, in dependency order, with the tasks they discharge:

1. Commit + push (finishes **1.2**).
2. Create staging resources (**3.1–3.2**): `d1 create fabaluna-db-staging --jurisdiction=eu`, `d1 create fabaluna-tags-staging`, buckets `fabaluna-cache-staging` / `fabaluna-public-staging` / `fabaluna-private-staging`; real ids replace the placeholders in `wrangler.jsonc`.
3. Deploy staging (**3.6**) → I send you the staging URL.
4. **One click for you:** R2 dashboard → `fabaluna-public-staging` → Public access → **Allow** → copy the `https://pub-….r2.dev` URL to me (it becomes `PUBLIC_AUDIO_BASE_URL`).
5. Set staging secrets (**7.7/8.6 prerequisites**): `BETTER_AUTH_SECRET` (I generate), `BETTER_AUTH_URL`, `AUTH_ALLOWED_EMAILS`, `RESEND_API_KEY`, `EMAIL_FROM`, `GOOGLE_CLIENT_ID/SECRET`, `REVALIDATE_TOKEN`, `PUBLIC_AUDIO_BASE_URL`.
6. Apply the migration and seed the staging database (**4.4 / 4.6** remote halves).
7. Staging verification sweep (**5.6, 6.5, 7.7, 9.7**): ISR + revalidation on staging, headers/noindex on staging responses, both sign-in methods incl. an allowlist refusal, playback + seek. **8.6–8.7:** I ask you for ~2 minutes in the Paddle sandbox (create the notification destination pointing at `https://<staging-url>/api/webhooks/paddle`, paste me the signing secret, then run the simulator scenarios: subscription created / renewed / canceled / past-due / duplicate delivery). **10.6:** CI failure drill once the repo is pushed.

## Phase 4 — Production (11.1–11.4, only after staging is green)

Same flow with production names; you approve the manual `deploy-production` workflow (it runs the Playwright suite first). Sandbox-signed deliveries being rejected by production becomes the isolation evidence for 11.4.

### Isolation drill — staging-secret webhook vs production (repeat after any deploy that touches the webhook path)

The two environments carry **different** `PADDLE_WEBHOOK_SECRET` values; production must refuse anything signed with the staging one. Ready-to-paste drill (the secret is only ever in your shell, never on disk):

```bash
read -s STAGING_SECRET   # paste the staging value (Paddle Sandbox → Notifications → destination signing secret)
BODY='{"event_type":"subscription.created","event_id":"drill-prod-isolation","occurred_at":"2026-11-27T10:00:00Z","data":{}}'
TS=$(date +%s)
SIG=$(node -e '
	const c = require("crypto"), [ts, body, secret] = process.argv.slice(2);
	console.log(ts + ";h=paddle_sig;content=" + c.createHmac("sha256", secret).update(ts + ":" + body).digest("base64"));
' "$TS" "$BODY" "$STAGING_SECRET")
curl -s -w "\nHTTP %{http_code}\n" -X POST https://fabaluna-web.siim-531.workers.dev/api/webhooks/paddle \
	-H "Paddle-Signature: $SIG" -H "Content-Type: application/json" -d "$BODY"
# expected: {"error":"invalid signature"} + HTTP 401
```

Then confirm production recorded nothing (`webhook_events` stays 0):

```bash
pnpm exec wrangler d1 execute fabaluna-db --env production --remote -y --json \
	--command "SELECT COUNT(*) AS webhook_events FROM webhook_events;"
```

## Phase 5 — Device checklists (12.1–12.2, ~15 min, needs iPhone + Android)

**Automated part first (~3 min, no phone needed):** `pnpm test:e2e:devices` drives the same e2e suites through an iPhone profile (WebKit — Safari's engine) and a Pixel profile (Android Chromium) against the local preview server: magic-link sign-in, free playback through the CSP redirect, entitled paid playback **with seek** (WebKit even shows the §6.5 iPhone shape — bare `200` first, `206` on seek), and the 401/403 gates. What still needs the real phones: steps 7–8 below — locked-screen playback, lock-screen controls, real app backgrounding.

Against the staging URL — iPhone **Safari**, Android **Chrome**, per device:

1. Sign in with an allowlisted address (magic link arrives by email).
2. `/dev/stream-test` → the **free tale** plays.
3. The **free chapter** plays (it 302-redirects to the public bucket URL).
4. The **paid chapter** while not entitled → must stay silent (403).
5. Tell me — I insert a test subscription for your user → the **paid chapter** now plays.
6. **Seek** (drag the scrubber) → playback continues from the new position.
7. **Lock the screen mid-playback** → audio keeps playing; lock-screen play/pause and seek controls respond; unlock → state consistent.
8. Background the browser / switch apps → playback continues.

Report anything odd; I fold the results into the spike report, then we archive the change — that is gate **G0**.

---

## Addendum — fabaluna.com attached (2026-11-27)

The zone `fabaluna.com` is active on the Cloudflare account and the Workers serve it. Routes live in `wrangler.jsonc` (`routes` + `custom_domain`), so every deploy keeps them attached:

| Host                     | Environment | Notes                                                                                                                      |
| ------------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| `fabaluna.com`           | production  | Canonical host                                                                                                             |
| `www.fabaluna.com`       | production  | Same Worker; a www → apex 301 is deferred to launch (site is `noindex` until `launch-free-mvp`)                            |
| `staging.fabaluna.com`   | staging     |                                                                                                                            |
| `*.siim-531.workers.dev` | both        | Kept (`workers_dev: true`): the Paddle sandbox webhook destination and the registered Google callback URI still point here |

Changed alongside:

- `BETTER_AUTH_URL` secrets: staging → `https://staging.fabaluna.com`, production → `https://fabaluna.com`. Magic links and better-auth origin checks now target the custom domains; **sign-in POSTs from the workers.dev hosts are origin-rejected (expected)** — sign in on the custom-domain hosts from now on.
- Zone settings: **Always Use HTTPS → on** (http 301s to https), **Min TLS → 1.2**. The app already sends `Strict-Transport-Security: max-age=31536000; includeSubDomains`.

**Owner follow-ups:**

1. ~~**Extend the CI token before the next push to `main`**~~ **Done (2026-11-27)** — the token has **Zone → DNS → Edit** scoped to zone `fabaluna.com`; the staging deploy attached the custom-domain routes green. Kept for reference: the deploy workflows' `CLOUDFLARE_API_TOKEN` needs that permission because `wrangler.jsonc` carries `routes`. Local deploys use the `.env` token, which already has it.
2. **Google OAuth client** (Phase 1.4): add authorized redirect URIs `https://staging.fabaluna.com/api/auth/callback/google` and `https://fabaluna.com/api/auth/callback/google` (keep the existing localhost and workers.dev ones). Until they are added, **Google sign-in is unavailable everywhere** (the authorize request now carries the custom-domain `redirect_uri`, and workers.dev origins are rejected); magic-link sign-in works on both custom-domain hosts already.
3. Quick re-check (device checklist steps 1–4 above) against `https://staging.fabaluna.com`.

Deferred to launch cleanup (not now): retire the workers.dev hosts (update the Paddle webhook destination + Google URIs first). ~~www → apex 301 redirect~~ **Done (2026-12-03)** — Single Redirect `www.fabaluna.com/*` → `https://fabaluna.com/$1`, 301, query preserved (see status-log). ~~`audio.fabaluna.com` custom domain on the public R2 bucket~~ **Done (2026-12-03) as `media.fabaluna.com`** — fix-site-review-findings renamed the host and shipped the full cutover (see status-log). ~~Resend domain verification for a branded `EMAIL_FROM`~~ **Done (2026-12-04)** — fabaluna.com verified in Resend (DKIM `resend._domainkey` + SPF via the `rsend`/`send` → `forge.rmta.net` CNAME delegation, return-path `send.fabaluna.com`; Resend's Cloudflare auto-configure created the records). DMARC `v=DMARC1; p=none;` added by hand (Resend only recommends it — required for Gmail/Yahoo bulk delivery; tighten to `p=quarantine` after a monitoring period). `EMAIL_FROM=Fabaluna <stories@fabaluna.com>` set on production AND staging (see status-log). Open email follow-up: `hello@fabaluna.com` (imprint contact) still cannot RECEIVE mail — no MX anywhere; enable Cloudflare Email Routing or use a different address before the Paddle application.

## SITE_URL per environment (add-seo-base, 2026-11-27)

Canonical links, `og:url` and the per-language sitemap addresses are composed from the `SITE_URL` value (design decision 1). It is provisioned like `PUBLIC_AUDIO_BASE_URL` — in `.dev.vars` locally, as a secret per environment. Unset or empty falls back to the fixed production constant `https://fabaluna.com` (robots.txt uses the same constant at build time).

| Environment | Value                          | Set with                                        |
| ----------- | ------------------------------ | ----------------------------------------------- |
| local       | `http://localhost:8787`        | `.dev.vars` (already set)                       |
| staging     | `https://staging.fabaluna.com` | `wrangler secret put SITE_URL --env staging`    |
| production  | `https://fabaluna.com`         | `wrangler secret put SITE_URL --env production` |

The staging secret was set during the add-seo-base verification sweep; production's is set before the next manual production deploy (any deploy that runs before that still serves correctly — the fallback constant is production's real origin).

## The content pipeline (add-pipeline-cli, 2026-11-27)

`pnpm pipeline` takes a public-domain source to a published, narrated episode from the command line. Full command reference: `pipeline/README.md`. This section is the owner setup + a title walkthrough.

### One-time setup (15 minutes)

1. Copy `.env.pipeline.example` to `.env.pipeline` (git-ignored) and fill in:

   | Key(s)                                       | Where to get it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
   | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `CLOUDFLARE_ACCOUNT_ID`                      | Dashboard → Workers & Pages → right sidebar (or `.env`, already there)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
   | `CLOUDFLARE_API_TOKEN`                       | **Create a dedicated token, least privilege:** Permissions `D1 → Edit` on `fabaluna-db-staging` + `fabaluna-db` only. The `.env` token works but is broader than needed                                                                                                                                                                                                                                                                                                                                                                                                                            |
   | `R2_ACCESS_KEY_ID` / `…SECRET…`              | Dashboard → R2 → Manage R2 API Tokens → **create S3 credentials scoped to the four buckets** (`fabaluna-public[-staging]`, `fabaluna-private[-staging]`), Object Read & Write                                                                                                                                                                                                                                                                                                                                                                                                                      |
   | `D1_DATABASE_ID_*`                           | Already filled from `wrangler.jsonc`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
   | `REVALIDATE_TOKEN_*`                         | The per-environment value of the Worker secret `REVALIDATE_TOKEN` (staging + production)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
   | `ELEVENLABS_API_KEY`                         | elevenlabs.io → avatar → Profile → API keys → Create. **Subscribe Creator tier** (see "Picking the ElevenLabs plan" below) — Creator is the minimum for `mp3_44100_192` segments, and your pipeline generates exactly that                                                                                                                                                                                                                                                                                                                                                                         |
   | `ELEVENLABS_EU_HOST`                         | Keep **false** — EU data residency is an **Enterprise-only** feature (verified 2026-11-27); the `eu.residency` host rejects Creator/Pro keys. Flip to `true` only on an Enterprise workspace with its own key                                                                                                                                                                                                                                                                                                                                                                                      |
   | `ELEVENLABS_MODEL`                           | `eleven_v4` default since 2026-11-28 (owner quality decision — live-smoked through the seam: line TTS + dialogue both accept it with our output format and voice settings; 100k-char API limit). v4 honours pronunciation-dictionary **phoneme** tags — `multilingual_v2` skipped them (alias-only), and non-English IPA **requires** v4-class models, so translated titles get real name control. Caveat: v4 interprets `[bracketed]` inline audio tags (`[pause]`, `[whispers]`) — keep brackets out of script text. Switch between runs to compare models (the comparison report collects this) |
   | `ELEVENLABS_DIALOGUE_CHUNK_CHARS`            | The dialogue per-request budget in characters. **Leave empty** (default): derived from the dialogue model — `eleven_v4` → 100,000 (a whole episode in ONE continuous request), any other model → 2,000 (the conservative fallback). Set an explicit value only to force re-chunking (provider limit change, an oversized script); a budget change re-renders the affected segments                                                                                                                                                                                                                 |
   | `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` | Any OpenAI-compatible chat endpoint (the retell/localize/script steps). Since 2026-11-28: `LLM_MODEL=openai/gpt-6-luna` (fallback), `LLM_MODEL_RETELL=openai/gpt-6.2-sol` + `LLM_MODEL_LOCALIZE=openai/gpt-6.2-sol` (prose/translation quality), script stays on the fallback; `LLM_REASONING_EFFORT=low` — the GPT-6 family DEFAULTS to medium and bills thinking tokens as output, so pin it (empty = don't send, for non-reasoning models). Rates live in `src/lib/pipeline/pricing.ts`; per-title LLM cost is now pennies (see the first-title spike's model-move section)                     |
   | `PIPELINE_COST_LIMIT_USD`                    | The per-batch refusal ceiling (default 25). **Provider spending alerts stay on** (plan §12) — the limit is a seatbelt, not the alarm                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

2. Sanity-check: `pnpm pipeline status` (needs no state → "No stories in progress"), then `pnpm pipeline status --env staging` against the live bucket.
3. Cast a story's voices once voices exist: `pnpm pipeline cast set-voice --provider elevenlabs --provider-voice-id <id> --lang en --display-name "Narrator"`, then `pnpm pipeline cast set <slug> --lang en --character Narrator --voice-id <voices.id>` (the `voices.id` prints on save). Cast consistency is enforced: one voice per character per story+language.

### Picking the ElevenLabs plan (verified against elevenlabs.io, 2026-11-27)

ElevenLabs sells two subscription lines with the same tier names: **ElevenCreative** (the app, `elevenlabs.io/pricing`) and **ElevenAPI** (developers, `elevenlabs.io/pricing/api`). Same prices, different allowances — the CLI pipeline is API-only, so the **ElevenAPI line** is the one that matters. At Creator the API allowance is **275k characters/month** (vs 121k credits on the Creative view); list prices are identical on every plan: TTS `multilingual_v2` **$0.08 per 1,000 chars**, Scribe **$0.20 per audio-hour**.

**Which plan beats which:** legacy "usage-based billing" (postpaid overage) is closed to new subscriptions; the replacement is prepaid **Top Up / PAYG** (min $5, drawn only after plan credits run out, funds expire after 12 months, service pauses at $0). PAYG overflow costs the same $0.08/1k chars as any tier's allowance — so there is **no price break-even between tiers**, only these real differences:

- **Creator ($22/mo; $18.33 annual; ≥5-concurrent requests)** — the floor for us: commercial use + `mp3_44100_192`. First full production run (~30 episodes incl. 25% redo overhead ≈ 319k chars + Scribe) costs **≈ $26 total** on Creator monthly + PAYG.
- **Pro ($99/mo)** — never wins on price at list rates; only for 10-way concurrency in parallel multi-title production.
- **Free tier** — non-commercial + attribution only, 128 kbps cap: unusable for Fabaluna.
- **EU data residency** — **Enterprise-only** (separate workspace + key). Our payload is public-domain story text and the pipeline discloses AI narration everywhere (EU AI Act Art. 50 is on us as deployer and is covered); the US-processing trade-off is documented here — revisit only if policy changes.

**Recommendation:** Creator on the API funnel + Auto Top Up enabled (default recharge $20 when balance < $10; enable 2FA to lift the $100/mo purchase cap, and note PAYG $0 pauses generation). Steady state (a few episodes/month) sits comfortably in Creator's allowance; rollover keeps unused credits 2 months (cap 2× quota; lost on downgrade).

**Verify in your dashboard** (owner-only; official pages disagree on three points): `GET /v1/user/subscription` → `character_limit` (275,000 = API economics; 121,000 = Creative economics) and `tier`; whether "Usage based billing" (legacy) or only "Top Up" appears; the actual Scribe credit deduction after one QA run (pages conflict: 330 credits/min vs ~1,100/hour); one test request with `output_format=mp3_44100_192` (if it 4xx-s, the account is somehow below Creator).

### A title, step by step (the walkthrough)

```bash
SLUG=the-three-little-pigs   # your slug

# 1. Source: fetch the PD text, create the draft story row(s)
pnpm pipeline source $SLUG --url https://www.gutenberg.org/files/... \
  --collection "English Fairy Tales" --ref "Jacobs 1890, pp. 12–16" \
  --ages 3-7 --kind tale --free-chapters 1
#    folk tale → omit --author (null author is honest: JSON-LD omits it)

# 2. Retell: LLM draft to the story bible → pipeline/work/$SLUG/retell.en.json
pnpm pipeline retell $SLUG --lang en
#    EDIT THAT FILE. Fix lengths (tale 900–1400 words), calm the ending,
#    write the about block (80–150 words) in your own voice.

# 3. Apply: similarity gate runs against the stored source artifact
pnpm pipeline retell $SLUG --lang en --apply --edited-by "Your Name"

# 4. Script: speaker script from the final text + cast sheet
pnpm pipeline script $SLUG --lang en --chapter 1
pnpm pipeline script $SLUG --lang en --chapter 1 --apply

# 5. Voice: dialogue mode (DEFAULT since add-dialogue-voice-default) — the
#    episode renders as ONE continuous Text-to-Dialogue performance when the
#    script fits the per-request budget (eleven_v4 → 100k chars, so any
#    realistic episode is one request; the state records the completed mode).
pnpm pipeline voice $SLUG --lang en --chapter 1
#    Repair loop: QA names offending lines → re-roll the episode:
#    --redo all (≈$0.40, the dialogue-mode fix — a re-roll is a new
#    performance; re-run master+qa after) · surgical: --mode line --redo 7
#    regenerates ONE line (≈$0.01) · budget: ELEVENLABS_DIALOGUE_CHUNK_CHARS
#    (empty = model-derived — see .env.pipeline.example; a budget change
#    re-renders instead of silently skipping)
#    German-sample outcome (2026-11-30): the first dialogue-mode German
#    render (the pigs, de draft) passed QA FIRST TRY — WER 0.8% (Scribe v3
#    handles German), −16.8 LUFS, −1.54 dBTP, one $0.43 request. The
#    `launch-german` audio risk is retired; evidence:
#    docs/spikes/dialogue-default-verification.md

# 6. Master: pauses + gain → two-pass loudnorm (−16 LUFS) → fade → MP3 96k mono
pnpm pipeline master $SLUG --lang en --chapter 1

# 7. QA: Scribe transcription vs script (WER ≤ 2%, zero missing sentences),
#    loudness/duration re-measured on the MASTERED file. Failures name the lines.
pnpm pipeline qa $SLUG --lang en --chapter 1

# 8. Publish: config check → gates → R2 uploads → D1 → cache purge.
#    --dry-run writes nothing and says whether the version would be
#    `published` or `beta`.
pnpm pipeline publish $SLUG --lang en --dry-run
pnpm pipeline publish $SLUG --lang en --edited-by "Your Name" --approved-by "Your Name" \
  --reviewed-by "Your Name"
#    --reviewed-by records the reviewer sign-off (reviewed_by/reviewed_at) and
#    publishes the version as `published` (indexable). WITHOUT it the version
#    publishes as `beta`: noindex, a beta label, and kept out of sitemaps,
#    feeds and alternate links (localization "Review before indexing"). This
#    applies to EVERY language, English too (EN is owner-reviewed, so you
#    pass your own name); German needs Sandmann's name, given only after his
#    sign-off. A review once recorded is kept: re-publishing without the flag
#    never downgrades a reviewed version to beta (pass the flag again after a
#    substantive text change to refresh the review date).
#    Book episodes 2+ open with the recap from the retell/localize draft:
#    apply stores it as the first paragraph of the episode text and records
#    it; publish refuses an episode without one.

# Any time:
pnpm pipeline status            # what waits at which step, and the cost so far
```

Interruptions are safe: every step is resumable and idempotent against the state manifest (`pipeline/<slug>/<lang>/manifest.json` in the private bucket). Generated audio never regenerates silently — only `--redo` does. A refused publish names every missing approval; fix exactly those and re-run.

Safety rails (harden-review-findings, 2026-12-01):

- **Production target.** Every mutating command (`source`, `retell`, `localize`, `script`, `voice`, `master`, `qa`, `publish` without `--dry-run`, `cast set`/`set-voice`, `dictionary`; `pnpm email weekly` without `--dry-run`; `pnpm metrics rollup`/`revenue`) asks you to type `production` when run with `--env production` in a terminal; a non-interactive run needs `--yes`. Config loading refuses a `.env.pipeline` whose staging and production D1 ids or buckets are equal.
- **Slugs** must match `^[a-z0-9]+(?:-[a-z0-9]+)*$` (lowercase, digits, single hyphens).
- **Voice spend is never lost.** The manifest is saved after every generated segment. Only failures known not to be billed are retried (HTTP 429/5xx, a connection that never opened); a timeout or a broken stream fails at once, since the request may already be paid for. If the private-bucket upload fails after generation, the audio is kept under `pipeline/work/<slug>/rescue/<lang>/` and the next `voice` run uploads it without a new request.
- **Stale line audio.** In `--mode line`, a finished line whose inputs changed (script text, voice, settings, model, dictionary) makes `voice` stop and name the lines. Re-run with `--redo all` or `--redo <line>`; nothing regenerates without being asked.
- **Script text** may not contain `[bracket]` audio tags (eleven_v4 acts them out); `script --apply` names the line.
- **QA is bound to the master's bytes.** `master` records a sha256 of the mastered MP3 and clears that chapter's QA when it re-encodes; `qa` records the digest it heard; `publish` refuses a QA that does not match the current master. A master from before this change gets its digest backfilled on the next `master` run (no re-encode), then re-run `qa`. A new master publishes under the next asset version (`chN-v2.mp3`), so caches never serve the old audio.
- **Publish order.** Publish checks the revalidate token first, uploads the audio, then writes D1 (the language version flips last), then purges caches. A failed run can be repeated and ends on the same asset version. Tales always go to the public bucket (all tale audio is free); book chapters beyond `--free-chapters` stay private.
- **`source` re-runs** refresh the story's metadata without touching its publication status.

Localization (German catalog = C17/C18, the machinery exists now):

```bash
pnpm pipeline localize $SLUG --lang de     # sheet + translation draft → pipeline/work/$SLUG/
# edit sheet.de.md AND retell.de.json — the translation follows the sheet
pnpm pipeline localize $SLUG --lang de --apply   # writes the de draft (awaiting its reviewer)
```

Pronunciation dictionaries (one per language, applied to every later generation):

```bash
pnpm pipeline dictionary my-names.pls --lang en
```

### Notes and guardrails

- **Placement is enforced**: a paid chapter's master goes to the private bucket only; when `free_chapters` shrinks, publish deletes the stale public objects. `covers/…` uploads are refused unless the exact image (by sha256) carries a recorded approval (see _Covers_ below).
- **Cost**: every request's cost is priced from `src/lib/pipeline/pricing.ts` (owner-updatable rates) and captured per item/asset in micro-dollars. A batch whose estimate exceeds `PIPELINE_COST_LIMIT_USD` is refused BEFORE it starts, naming estimate and limit.
- **The first real title** (The Three Little Pigs, Jacobs 1890 — folk tale, null author) runs end to end on STAGING in both generation modes; the model × mode comparison, cost per finished minute and QA flag rate land in `docs/spikes/pipeline-cli-first-title.md`. Production stays unseeded by design.
- The CLI is laptop-local by design (ffmpeg + node). C21 moves the same pure logic into Cloudflare Workflows; nothing under `src/` imports `pipeline/`, so the web app never grows.

### Covers (add-story-covers, 2026-12-02)

Covers are a separate track: a story publishes fine without one (the site shows the default card), and a cover can be added to a live story at any time.

```bash
# 1. Candidate. The first run writes the English visual brief; edit it in
#    pipeline/work/$SLUG/cover-brief.en.json and run again (--redo) if a character is off.
pnpm pipeline cover $SLUG --lang en               # ≈ $0.05; prints the image path, alt draft and checklist
pnpm pipeline cover $SLUG --lang en --dry-run     # the full prompt + cost estimate, no calls
pnpm pipeline cover $SLUG --lang en --redo        # a NEW candidate (v2…); the approved one stays live

# 2. Look at pipeline/work/$SLUG/cover.en.v1.png against the printed trademark checklist.
#    Edit the alt text in pipeline/work/$SLUG/cover.en.json if needed (≤125 characters).

# 3. Approve. On a live language version this uploads and revalidates at once;
#    otherwise `publish` places it with the version.
pnpm pipeline cover $SLUG --lang en --approve --approved-by "Your Name"

# Books: one cover per episode, in the book's style with the book's characters.
pnpm pipeline cover $BOOK --lang en --episodes 1-5
pnpm pipeline cover $BOOK --lang en --episodes 1-5 --approve --approved-by "Your Name"
```

- **Trademark checklist:** `pipeline/covers/<slug>.json` lists what the cover must not imitate (film costumes, colour schemes, poses). Write one before generating any tale with a famous adaptation; `status` warns when it is missing.
- **Style:** `pipeline/styles/house.json` is the default. Changing its wording means bumping `version`. Approved covers are never regenerated silently; use `--redo` to move a story to the new version.
- **Title spelling:** the generated title is read back and compared letter for letter, diacritics included. After two misspellings (`COVER_TITLE_RETRIES`) the pipeline generates a text-free picture and draws the title itself, and the output says "(title drawn in code)".
- **Rollback:** set `cover_version` to NULL on the row and revalidate the page; the site falls back to the default card.

### Intro, outro and bedtime music (add-audio-bookends, 2026-12-02)

Every tale and episode opens with a short spoken intro and closes with an outro that ends in a goodnight (book episodes before the last add a calm "next time" line). They are approved before any speech is generated; `voice` refuses without the approval.

```bash
# 1. Draft (≈ $0.005) into pipeline/work/$SLUG/bookends.$LANG.json — edit freely.
pnpm pipeline bookends $SLUG --lang en               # books: --episodes 1-5
# 2. Approve (German: Sandmann). Editing the draft later voids the approval.
pnpm pipeline bookends $SLUG --lang en --approve --approved-by "Your Name"
# 3. Then the usual voice → master → qa → sign-off → publish. On a story that already
#    has audio, voice renders ONLY the two bookends; the story segments are reused.
pnpm pipeline voice $SLUG --lang en --redo-bookend intro   # re-render one bookend after a QA miss
```

- No spoken AI disclosure (owner decision 2026-12-02): the label stays on pages and in the podcast show/episode descriptions. Bookends must never claim a human storyteller.
- Hard checks on approve: intro ≤ 60 words, outro ≤ 50, no "!!", no all-caps words. Warnings only: missing goodnight / "next time" wording.

**Bedtime music** is not in the episode files. The player loops one shared track after a story ends (and after an episode when the next one does not start), for the length the parent picks in the player menu — Off · 5 · 10 · 20 · 30 · 45 min · 1 · 1½ · 2 h, default 10, remembered on the device. "Stop music" sits on the good-night close.

```bash
# Once per track: builds a seamless loop, −24 LUFS, uploads to the public bucket,
# keeps the original privately, writes pipeline/music/bedtime.json + src/lib/player/bedtime-music.json.
pnpm pipeline music --file ~/music/track.mp3 --source "Where it came from" \
  --licence "Licence name / terms" --licence-url https://… --attribution "Artist" --dry-run
# Then commit both JSON files and deploy — the music appears in the player after the deploy.
```

- The licence must allow commercial use; it is recorded with the track. Listen to the loop point once before deploying.
- Replacing the track = run `music` again with the new file (it becomes the next version) and deploy. No episode is re-mastered or re-approved.
- Off switch: set `"track": null` in `src/lib/player/bedtime-music.json` and deploy.

## Public-bucket CORS policy (`audio-cors`, 2026-11-27)

**Why it exists:** the free-chapter stream redirects to the cross-origin public bucket (`/api/stream/…` → `pub-….r2.dev`), and the player routes the `<audio>` element through a Web Audio gain node (the iOS sleep-timer fade). Per the Web Audio spec, cross-origin media fetched **without a CORS approval outputs silence** through a media source node — the element plays, time advances, nothing is audible. Found on the first real title (2026-11-27): the master was healthy (−16.7 LUFS), the HTTP chain was green, playback was silent. The fix is two halves that belong together:

1. `crossOrigin="anonymous"` on the player's `<audio>` element (`src/components/player/Player.tsx`) — requests the media in CORS mode. Guarded by the e2e test `the audio element fetches media in CORS mode`.
2. A CORS policy on **both** public buckets answering those requests (`fabaluna-public-staging`, `fabaluna-public`). Set 2026-11-27 with:

```bash
npx wrangler r2 bucket cors set fabaluna-public-staging --file cors-public.json --force
npx wrangler r2 bucket cors set fabaluna-public        --file cors-public.json --force
```

where `cors-public.json` is `{ "rules": [{ "allowed": { "origins": [the site origins], "methods": ["GET", "HEAD"], "headers": ["range"] } }] }`. Allowed origins: `https://staging.fabaluna.com`, `https://fabaluna.com`, `https://www.fabaluna.com`, both `*.siim-531.workers.dev` hosts, `http://localhost:8787`. **If a public bucket is re-created or a new environment appears, re-apply the policy** — without it the CORS-mode media load fails outright (no playback at all), which is the failure mode you want in dev, not in prod. Verify with:

```bash
curl -sSI -H "Origin: https://staging.fabaluna.com" -H "Range: bytes=0-1023" \
  "https://<pub-hash>.r2.dev/<lang>/<slug>/ch1-v1.mp3" | grep -i access-control
# expect: Access-Control-Allow-Origin: https://staging.fabaluna.com
```

## The podcast feed (add-podcast-feed, 2026-11-28)

**What it is:** the audio-discovery channel (site plan §5) — a per-language RSS 2.0 feed of the FREE TALES at `/<lang>/podcast.xml` (e.g. `https://fabaluna.com/en/podcast.xml`). It needs no publish-side work: the route reads the database per request, so a tale published by the pipeline appears in the feed at the first directory poll. Items are published tales only (books mix free and paid chapters); each carries the tale page as its permalink GUID, a pubDate from the review sign-off time, and the public MP3 master as its enclosure.

**Directory submission (Spotify / Apple, owner content work):** submission happens WITH content, before C13 opens search indexing. The checklist:

1. **Feed address** — the per-language URL above (English first; a language without a feed address simply has none).
2. **Show copy already discloses the AI narration** — the feed's show description and every episode description say "narrated with AI voices" (EU AI Act Art. 50; Apple also asks "is this show AI-generated?" — answer yes, narration generated with AI, human-edited).
3. **Owner email** — `<itunes:email>` is the placeholder `hello@fabaluna.com` (constant `PODCAST_OWNER_EMAIL` in `src/lib/seo/podcast-feed.ts`). Update it to the owner's directory identity BEFORE submitting; directories use it for show verification, no mail is sent from it.
4. **Art** — `public/podcast-art-<lang>.png` (one per language, 1400×1400, square, ≤512 kB; the tagline and AI-narration line are localized — add a language's entry to `TAGLINES` in the generator when it is enabled). Episodes carry their tale's published cover (the 1400 JPEG) as `<itunes:image>`. Regenerate after rebranding with `pnpm exec tsx scripts/generate-podcast-art.ts` and commit the result; the feed picks it up on the next request (no cache).
5. **Apple specifics** — category Kids & Family → Stories for Children, explicit false, episodic type: all already emitted. Apple validates the feed at submission and rejects art that is not square or too large; both are guarded (the generator refuses files over 512 kB).
6. **Where to submit** — Apple Podcasts Console (podcastsconnect.apple.com) and Spotify for Creators (creators.spotify.com) each take the feed URL once; updates propagate by their polls (daily-ish). No sitemap or page badge references the feed yet (no feed-discovery UI this change) — adding one later is a separate change.

**Guardrails:** a disabled language 404s (`/de/podcast.xml`); beta and draft tales never appear (the shared published-only query rules); a market-restricted tale is hidden by the same SQL predicate the pages use; a tale without a ready master is not an episode. The feed is dynamic by design (one indexed D1 read per directory poll) — if traffic ever justifies caching, ISR plus the planned `feed:<lang>` tag is the documented upgrade path (plan §7.2 amendment, recorded in the route).

## Listening analytics (add-listen-tracking, 2026-11-28)

**What it is:** the first-party measurement the roadmap gates are decided from (site plan §7.8, plan §10's G1/G2). The player reports `started`, the 25/50/75% milestones, `completed` and delta-seconds to `POST /api/listen`; a nightly cron (03:00 UTC) rolls the raw events into daily aggregates and deletes raw events older than 35 days. Anonymous visitors are measured with a per-page-load random session id only (no cookie, no storage, nothing that survives the page); signed-in events carry the account id attached server-side. Cloudflare Web Analytics (below) is the only other measurement — no trackers, no ads.

### Reading the gates

```bash
pnpm metrics gates --lang en --days 28          # the G1/G2 numbers for a language + window
pnpm metrics payback                            # every language: ledger cost vs recorded revenue
pnpm metrics payback --lang en                  # one language
```

- **tale completion** — completions ÷ starts for TALES in the window. The G1 bar (≥ 50% after four weeks of data) reads this line.
- **chapter-2 progression** — starts(chapter 2) ÷ starts(chapter 1) over BOOKS. It is a starts ratio by design: anonymous listeners cannot be paired across chapters, and the autoplay handoff is what makes chapter-2 starts follow chapter-1 sessions.
- **checkout per paywall view** and the paying share read rollup columns/events that C14/C15 will emit — they print `n/a (no data)` (not zeros pretending to be measurements) until then.
- **7-day return** — first-time listeners who listen again within a week (the site plan's engagement row).

### Recording a month's revenue

The payback report needs revenue the owner enters monthly until billing attribution is automatic (C14+ writes the same table itself):

```bash
pnpm metrics revenue --lang en --month 2026-12 --net-usd 12.34 --note "first month"
```

Re-recording a month corrects it (the row upserts on month+language). Money is stored as integer micro-dollars; the report prints 4 decimals.

### Rollup checks and backfills

The cron runs automatically, but the exact same statements can be run by hand — for verification, after an incident, or to backfill a day missed while the Worker was down:

```bash
pnpm metrics rollup --env staging     # or --env production
```

Each run recomputes the LAST 3 UTC DAYS from raw events (idempotent upserts — re-running converges, late pagehide beacons are caught) and deletes raw events past 35 days. A backfill for older days: the plans live in `src/lib/analytics/rollup.ts` (`buildRollupPlans(nowMs)` — pass the missed day's end as `nowMs` from a one-off script; a day whose raw events survive retention rolls up correctly).

**Checking the nightly cron ran:** pick any morning,

```bash
# staging (D1 console or REST): yesterday's rollup rows exist without a manual run
wrangler d1 execute fabaluna-db-staging --env staging --remote --command \
  "SELECT day, COUNT(*) AS episodes, SUM(starts) AS starts FROM listen_rollups GROUP BY day ORDER BY day DESC LIMIT 5" -y
```

If a day is missing, run `pnpm metrics rollup --env <env>` (catches the last 3 days) and check the Worker's logs for `[listen-rollup] failed:`.

**Caveat:** a manual rollup is byte-for-byte the cron's job — including the retention delete. If a retention-probe check for the nightly cron is pending (the 2026-11-28 probe, checked by automation), do NOT run a manual rollup before that check fires: it would delete the probe and make the check vacuous. If you did, re-plant the probe (same id, `at` = now − 40 days) and note it.

### Cloudflare Web Analytics (owner setup, cookieless)

**DONE 2026-12-04.** The token was recovered and wired entirely via API + wrangler — no dashboard step needed:

1. The account already carried one Web Analytics site (created 2026-11-27 during the spike era, `host: null`, `auto_install: false` — the correct posture, since the app renders its own beacon via `AnalyticsBeacon`; auto-install would DOUBLE-count). Its `site_token` was read from `GET /accounts/:id/rum/site_info/:tag` (the current API path is `rum/site_info`, underscore — `rum/site/info` and `web_analytics/sites` are dead routes) and stored: `wrangler secret put CLOUDFLARE_WEB_ANALYTICS_TOKEN --env production` — set 2026-12-04.
2. Verified live minutes later: `/en/signin` (never cached) renders `static.cloudflareinsights.com/beacon.min.js`; the ISR-cached `/en` homepage picked it up too.
3. **Automatic injection stays OFF** (the app injects its own beacon; both enabled = double-counting).
4. Permission note: the `.env` token can READ RUM sites but cannot CREATE them (needs Account Settings Write). A second, named `fabaluna.com` site can be created in the dashboard later if the unnamed entry bothers — swapping tokens then is one `wrangler secret put`.
5. Staging secret: optional, not set (staging traffic is the owner + sweeps only).

### Guardrails

- Nothing under `src/` may read a client-sent user id for events — the endpoint attaches it from the session (events cannot be attributed to another account).
- The endpoint performs zero database reads (shape-validate → insert → 204); rate limiting of public endpoints belongs to C15's hardening.
- Raw `listen_events` expire after 35 days; the aggregates persist forever. Do not "clean up" `listen_rollups`/`listen_user_days` — they are the only durable record.
- `pnpm metrics` reads `.env.pipeline` and runs against the environment you name — double-check `--env` before a `rollup` or `revenue` write.

## Accounts (add-free-accounts, 2026-11-28)

**What exists:** free accounts carry the free tier's value — favorites and resume-across-devices. Sign-in is passwordless: a magic link (one-time, expires in 5 minutes) or Google, both through better-auth with server-side sessions on `__Secure-` cookies. The surfaces: `/<lang>/signin` (localized form + Turnstile widget) and `/<lang>/account` (favorites, sign-out, deletion; noindex, never cached). A plain "Account" link sits in every language tree's header.

### Architecture in one paragraph

Every POST to `/api/auth/*` passes a guard (src/lib/auth/route-guard.ts) before better-auth runs: the Cloudflare rate-limiting binding `AUTH_LIMITER` (30 POSTs per 60 s per IP, GETs unlimited, skipped in local dev and when the binding is absent) and — on the two send paths `sign-in/magic-link` and `sign-in/social` — a Turnstile check verified server-side (the widget token is stripped before better-auth sees the body; 400 on refusal). Fail-closed: outside development a missing `TURNSTILE_SECRET_KEY` refuses the send, so no email ever goes out unchallenged. The magic-link sender keeps its own gates (allowlist first, then Resend).

### The C13 launch steps (do these before opening sign-ups)

1. **Real Turnstile keys for production** — create a Turnstile widget in the Cloudflare dashboard, then:

   ```bash
   wrangler secret put TURNSTILE_SITE_KEY --env production    # the public site key
   wrangler secret put TURNSTILE_SECRET_KEY --env production  # the secret key
   ```

   Staging and all local/e2e work run on Cloudflare's documented always-pass dummy pair (`1x00000000000000000000AA` / `1x0000000000000000000000000000000AA`); staging carries them as the same-named secrets — replace them only if you want a real challenge there too.
2. **Remove the sign-up allowlist** — production refuses every address not in `AUTH_ALLOWED_EMAILS` (a second gate also refuses unknown users at session creation). At launch, either set a production allowlist you are happy with or accept that any address may sign up (the Turnstile + rate limit are the abuse protection then). Decision point for C13's launch build.
3. **Google callback URIs** — still pending from 2026-11-27: add the two custom-domain callback URIs in the Google console (runbook addendum above). Until then Google sign-in works only on the workers.dev hosts.

### Where account data lives (the deletion contract)

`POST /api/account/delete` (typed email confirmation in the UI) wipes, in ONE transaction: `session`, `account`, `favorites`, `progress`, `email_preferences`, `listen_user_days`, the `user` row, and any `verification` rows whose embedded JSON email matches. Raw `listen_events` keep their anonymous place in the aggregates but lose the identity (`user_id` → NULL). A subscription with status active/trialing/past_due blocks deletion with a "cancel first" message until the C14 portal exists.

**Standing rule:** any change that adds a per-user table adds its delete to `src/lib/accounts/delete-account.ts` in the same change.

### Dummy-key posture on staging

Staging's sign-in form shows the Turnstile widget with the dummy site key — it renders and auto-passes, so the sweep and any manual check need no interaction. The envelope is still exercised: a POST without a token is refused with 400 even on staging (the gate reads the secret, and staging HAS the dummy secret). Only `NEXTJS_ENV=development` (local dev/preview) skips the gate entirely.

## The weekly email (add-weekly-email, 2026-11-28)

**What exists:** the accounts capability's "Opt-in email" requirement, end to end. A signed-in user can opt in on `/<lang>/account` ("Weekly story email", default OFF); the Friday 15:00 UTC cron sends each opted-in user at most one digest featuring up to three stories published since their last digest (or since they opted in); every email carries a one-step unsubscribe link that works signed-out, plus RFC 8058 one-click headers so Gmail's "unsubscribe" button works without opening the mail. Empty week → no email, and the window still reaches back next week. No tracking pixels, no click tracking (privacy posture, plan §9).

### Architecture in one paragraph

`worker.ts`'s scheduled handler discriminates the two cron expressions (`controller.cron`): the nightly rollup at 03:00 UTC, the digest at `0 15 * * 5`. `runWeeklyEmail` (src/lib/email/resend.ts) per language: list opted-in users (query layer `listOptedInUsers`, the address joined from the auth user), for each select stories in the window `(COALESCE(last_emailed_at, opted-in moment), run start]` — published-only and market-visible like every listing — skip the empty, send sequentially through Resend (the magic-link pair `RESEND_API_KEY` + `EMAIL_FROM`; no new secrets), and stamp `last_emailed_at` ONLY after a successful send. Missing configuration aborts the whole run BEFORE any send (loud logged error). Flipping the toggle off → on clears the stamp: a returning user gets what is new since they came back, not a backlog. Unsubscribe links are HMAC-signed (`EMAIL_UNSUBSCRIBE_SECRET ?? BETTER_AUTH_SECRET`, no expiry — the token can only turn email OFF); rotation invalidates old links, and the invalid state points at the account page.

### Owner commands (`pnpm email`)

```bash
pnpm email weekly --env staging --dry-run          # who would get mail, what it says; writes nothing
pnpm email weekly --env staging                    # a real manual run (same code path as the cron)
pnpm email unsubscribe-url --user <id> --env staging   # mint a test unsubscribe link
```

Dry-run needs no keys; a real send and link minting read `RESEND_API_KEY`, `EMAIL_FROM` and the signing key from `.env.pipeline` (copy the WRANGLER SECRET values; see `.env.pipeline.example`, the weekly-email section).

### Where the signing key lives per environment

Production carries a dedicated `EMAIL_UNSUBSCRIBE_SECRET` (set 2026-12-04 per fix-site-review-findings task 5.6; before that it signed with the `BETTER_AUTH_SECRET` fallback). Staging carries a dedicated `EMAIL_UNSUBSCRIBE_SECRET` set during the 2026-11-28 sweep so links could be minted and verified end to end; its value is in `.env.pipeline` on the laptop (same file the minting command reads). Rotation invalidates old links; the invalid state points users at the account page.

### The one real-send check (do before launch)

The dry-run proves selection, not DELIVERY. Once: opt in your own address on staging (account page → check the box), run `pnpm email weekly --env staging` (or wait for a Friday), and confirm the digest lands in the INBOX, not spam. If Gmail offers its one-click unsubscribe button, try it — the preference row should flip (check with `wrangler d1 execute fabaluna-db-staging --env staging --remote --command "SELECT * FROM email_preferences"`). Marked-and-sent users see the digest window start from that stamp, so run the check when a test digest is acceptable.

### Guardrails

- The cron sends to REAL opted-in addresses on staging — keep the allowlist discipline for sign-ups and remember staging is a shared surface.
- Digest content strings are English-only by design (the digest is per language; new markets bring their own).
- `pnpm email weekly` from the laptop uses the same D1 REST statements as the cron (the query layer's plan builders) — a dry-run result IS what the cron will do.

## Launch (launch-free-mvp, 2026-11-29)

**What shipped:** the three production-opening pieces of the free MVP — (1) a daily database export at 04:00 UTC to the `fabaluna-backups` R2 bucket (EU jurisdiction, `staging/` and `production/` prefixes, newest 30 days kept), (2) heartbeats: every scheduled job upserts a `cron_heartbeats` row (job, day, outcome, finish time), so the nightly rollup / weekly digest / backup are observable with one query instead of planted probes, (3) the launch build: `pnpm deploy:prod` prefixes its build with `ALLOW_INDEXING=true` — the ONLY place the flag is set — which drops the global `X-Robots-Tag: noindex` and flips robots.txt to the allow branch with the per-language sitemap references. Sign-in opens at launch: `AUTH_ALLOWED_EMAILS` is enforced only while its secret is configured; absent → any address may sign in, with the C11 protections (Turnstile fail-closed on the send paths + 30 POSTs/60 s per IP) unchanged. The cookieless Web Analytics beacon renders on pages only while `CLOUDFLARE_WEB_ANALYTICS_TOKEN` is set (zero script tags otherwise — the pinned default). Staging stays dark and allowlisted throughout.

### Provisioning checklist (owner, before the launch deploy)

```bash
# 1. Backups bucket — DONE (created EU-jurisdiction 2026-11-29; the deploy
#    fails at the binding if it is ever missing):
wrangler r2 bucket info fabaluna-backups --jurisdiction=eu

#    GOTCHA (learned 2026-11-30, first nightly run): the export failed in
#    BOTH environments with a `failed` heartbeat. TWO independent issues:
#      1) the real root cause: remote D1 refuses reads of its internal
#         `_cf_KV` table (SQLITE_AUTH 7500) while local miniflare reads it
#         fine — fixed in commit bcd63ff (the `_cf_` prefix is excluded in
#         src/lib/backup/plan.ts).
#      2) a same-named stray DEFAULT-jurisdiction (WNAM) bucket existed
#         alongside the EU one, and the binding carried no "jurisdiction"
#         field — so it resolved the WRONG bucket. Fix: every BACKUPS_BUCKET
#         binding in wrangler.jsonc pins "jurisdiction": "eu" (REQUIRED for
#         non-default-jurisdiction buckets), and the stray was deleted:
#         wrangler r2 bucket delete fabaluna-backups
#         (run WITHOUT --jurisdiction — verify first with `bucket info`
#         WITHOUT the flag: location WNAM + object_count 0 = the stray;
#         the EEUR bucket is the one to KEEP).

# 2. Real Turnstile for production — DONE 2026-11-29 (widget "fabaluna.com (Spin)",
#    managed; secrets TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY live on the
#    production Worker; secret validated against siteverify, gate proven live:
#    no token -> 400, garbage token -> 400 through the real siteverify call,
#    widget renders with the real site key).
#    TWO FOLLOW-UPS for you:
#    a) ~~ADD www.fabaluna.com to the widget's hostnames~~ DONE 2026-12-04 —
#       added via the dashboard; verified by API read: domains are now
#       127.0.0.1, fabaluna.com, localhost, www.fabaluna.com. (API note: the
#       .env token can READ widgets but cannot PATCH them — 405; Turnstile
#       Edit is still not on any project credential. The legacy
#       `POST /zones/:id/email/routing/enable` lesson does not apply here.)
#       Sign-in now works identically on apex and www.
#    b) One real-browser success check (the automated run hits the interactive
#       challenge from this machine): open https://fabaluna.com/en/signin,
#       solve the widget, send a link to a NON-allowlisted address — the
#       neutral "check your inbox" state proves the success path (no email
#       goes out). Or, from a desktop session:
#         TW_HEADLESS=0 pnpm exec tsx scripts/validate-turnstile.ts https://fabaluna.com
#       (click the challenge in the opened window; the script then asserts
#       fresh-token 200 + replayed-token 400 itself).
#       -> CONFIRMED by the owner 2026-11-29 (real-browser check done).
wrangler secret put TURNSTILE_SITE_KEY --env production
wrangler secret put TURNSTILE_SECRET_KEY --env production
#    Without these, production refuses every unchallenged sign-in send with
#    400 — sign-up cannot half-open: both this step and step 5 land together.

# 3. ~~Resend sending domain: add fabaluna.com in the Resend dashboard, add the
#    DKIM/SPF DNS records it shows to the Cloudflare zone, wait for Verified.~~
#    **Done (2026-12-04)** — domain added via Resend's Cloudflare auto-configure
#    (DKIM + CNAME-delegated SPF, Verified; return-path send.fabaluna.com) and
#    DMARC `v=DMARC1; p=none;` added manually. The From is set on production:
wrangler secret put EMAIL_FROM --env production        # set (2026-12-04): Fabaluna <stories@fabaluna.com>

# 4. ~~Google OAuth callbacks for the custom domains~~ DONE 2026-12-04 —
#    both redirect URIs live on the OAuth client:
#      https://fabaluna.com/api/auth/callback/google
#      https://www.fabaluna.com/api/auth/callback/google
#    Verified from this machine by probing Google's authorization endpoint
#    with each redirect_uri (unregistered URIs return redirect_uri_mismatch;
#    both returned 302 → accepted).

# 5. ~~OPEN SIGN-IN (the launch decision): remove production's allowlist.~~
#    DONE 2026-12-04 (launch deploy day) — secret deleted; staging KEEPS its
#    list (staging-critical: the sweep asserts the refusal). Post-deletion
#    gate proven on the live launched build: magic-link POST with no
#    turnstile token → 400 (fail-closed), so sign-in is open but still
#    challenged.
wrangler secret delete AUTH_ALLOWED_EMAILS --env production

# 6. Web Analytics token: dashboard → Analytics & Logs → Web Analytics
#    (copy the JS snippet token), then:
wrangler secret put CLOUDFLARE_WEB_ANALYTICS_TOKEN --env production
#    Pages rendered BEFORE the token existed bake no beacon — trigger a full
#    revalidation after setting it (the endpoint REQUIRES a JSON body with
#    tags/paths — a bodyless curl 400s; done 2026-12-04):
curl -X POST "https://fabaluna.com/api/admin/revalidate" -H "Authorization: Bearer <REVALIDATE_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"tags":["lang:en","lang:de","catalog:en","catalog:de"],"paths":["/en","/de"]}'
#    NOTE: the token must MATCH the Worker secret — on 2026-11-29 production's
#    REVALIDATE_TOKEN drifted from the laptop's .env.pipeline value (every
#    revalidate call 401'd); the Worker secret was re-set to the laptop value
#    to restore the contract. A 401 after a future rotation means the same
#    drift: re-run `pnpm exec wrangler secret put REVALIDATE_TOKEN --env
#    production` with the .env.pipeline value (or update the file).

# 7. Uptime monitor (any free external checker) on:
#      https://fabaluna.com/api/health          # expect {"status":"ok",...}

# 8. LEGAL PAGES (add-legal-pages; REQUIRED before the Paddle LIVE
#    application — Paddle's compliance review reads them):
#    a) Fill the imprint placeholders — DONE 2026-12-01 (SeoWeb OÜ,
#       board member Siim Liimand, registry code 12629973 in the
#       Estonian Commercial Register, VAT EE102203190, Saadjärve tee 5
#       address, hello@fabaluna.com, +372 5647 1230; the intro note
#       identifies the company and no longer mentions placeholders). Re-verify after
#       any deploy:
#         curl -s https://fabaluna.com/en/imprint | grep -c "\["   # expect 0
#    b) Review the four pages of copy (terms/privacy/refund/imprint) —
#       they are careful plain-language drafts, NOT legal advice; adjust
#       anything that does not match how you actually operate.
#    c) Keep them in sync with reality as the product grows (e.g. the
#       refund policy names Paddle as merchant of record and a voluntary
#       14-day money-back on a first purchase — owner decisions
#       2026-12-01; Estonian law governs; contact hello@fabaluna.com).
```

### The launch sequence (after 12–15 tales + 2 books are published on production)

```bash
pnpm deploy:prod        # the flag build — the ONLY indexing-opening deploy
```

Then the sweep (below), Search Console + Bing registration, the Phase 5 device checklist against production. Post-launch, production deploys are ALWAYS `pnpm deploy:prod` from the laptop: a GitHub "Deploy production" workflow dispatch builds WITHOUT the flag and would silently re-close indexing (the workflow's header comment says the same; the robots.txt check below exposes the state either way — recrawl stops if you ever want it closed: rebuild without the flag or dispatch the workflow).

### Launch sweep (production)

```bash
BASE=https://fabaluna.com
curl -s "$BASE/robots.txt" | head -5       # allow branch: "Disallow:" lines only + Host/Sitemap refs
curl -s "$BASE/robots.txt" | grep -i sitemap  # https://fabaluna.com/en/sitemap.xml
curl -sI "$BASE/en" | grep -i x-robots     # (no output — header GONE on public pages)
curl -s  "$BASE/en/sitemap.xml" | grep -c "<loc>"   # > 4: static pages + real content
# private surfaces keep noindex via META (the X-Robots header was the
# dark-mode global and is absent in the flag build — next.config.ts emits it
# only when ALLOW_INDEXING != true; account/signin pages set
# `robots: { index:false, follow:false }` metadata instead):
curl -s "$BASE/en/account" | grep -o '<meta name="robots" content="[^"]*"'   # noindex, nofollow
curl -s "$BASE/en/signin"  | grep -o '<meta name="robots" content="[^"]*"'   # noindex, nofollow
curl -s  "$BASE/en/podcast.xml" | grep -c "<item>"  # the feed has the published tales
# streams still gated:
#   free chapter → 302 → audio/mpeg; paid chapter without a session → 401
# backups + heartbeats after the next 04:00 UTC run:
wrangler d1 execute fabaluna-db --env production --remote --command "SELECT * FROM cron_heartbeats ORDER BY day DESC LIMIT 10" -y
wrangler r2 object get fabaluna-backups/production/$(date -u +%F)/d1.jsonl --file /tmp/prod-backup.jsonl 2>/dev/null && wc -l /tmp/prod-backup.jsonl
# staging re-check: still noindex (X-Robots-Tag present), still allowlisted (secret listed):
curl -sI https://staging.fabaluna.com/en | grep -i x-robots
wrangler secret list --env staging | grep AUTH_ALLOWED_EMAILS
```

### Checking the scheduled jobs (replaces probe rows)

```bash
# What ran, when, and whether it passed (any environment):
wrangler d1 execute fabaluna-db-staging --env staging --remote \
  --command "SELECT * FROM cron_heartbeats ORDER BY day DESC LIMIT 10" -y
# jobs: listen-rollup (03:00 UTC daily) · database-backup (04:00 UTC daily) · weekly-email (Fri 15:00 UTC)
# The backup's own heartbeat rides inside each export, so the export carries
# proof it ran even before you check anything.
```

### Restore from a JSONL export (account-level loss; Time Travel covers point-in-time)

Each export is one JSONL object: line 1 is `{"meta":{...}}` (format `fabaluna-d1-export/1`, env, timestamp, per-table row counts); every following line is `{"table":"<name>","row":{...}}`. Restore order matters only in that MIGRATIONS come first (the export excludes the migration ledgers):

```bash
# 1. Provision/point at the target database and apply ALL migrations:
wrangler d1 migrations apply fabaluna-db --env production --remote
# 2. Get the newest export (see the sweep command above; list objects with
#    the S3 API or `wrangler r2 object get fabaluna-backups/production/<date>/d1.jsonl`).
# 3. Replay the rows (INSERT OR REPLACE; no FKs exist, so order is free):
python3 - << 'PY'
import json, sqlite3   # or pipe into wrangler d1 execute in batches
lines = open("/tmp/prod-backup.jsonl").read().splitlines()
meta = json.loads(lines[0])["meta"]; print("restoring", meta["env"], meta["at"], "tables:", len(meta["tables"]))
rows = [json.loads(l) for l in lines[1:] if l]
# group by table, then INSERT OR REPLACE INTO t (cols) VALUES (?) — every
# column present in the row object, values bound, never string-interpolated.
PY
```

### Rollback notes

- **Recrawl must stop** → rebuild WITHOUT the flag: dispatch the GitHub "Deploy production" workflow (or run `opennextjs-cloudflare build && opennextjs-cloudflare deploy --env=production`); the noindex header and disallow-all robots.txt return immediately for crawlers that respect robots (Google re-removes within days). Sign-up re-closes with `wrangler secret put AUTH_ALLOWED_EMAILS --env production`.
- **Code rollback** → `wrangler rollback --env production` (the Worker version prior to the launch deploy). The migration (`cron_heartbeats`) and the backup binding are additive and harmless to any earlier version.
- **Backup cron misbehaving** → inert by design if the bucket binding is missing: failures are logged and heartbeated, nothing else changes. Remove the third entry in `wrangler.jsonc` `triggers.crons` to retire it.

### The G1 clock

The Stage 1 gate needs four weeks of unattended `pnpm metrics gates --lang en` data after launch (plan §10). Heartbeats are the standing evidence the nightly rollup actually ran on production every one of those nights; the backups are the standing evidence the catalog survives the dashboard. Record the launch date here when it happens: ____.

## Local e2e pitfalls (2026-11-28 design pass)

Two traps cost real time during the first design pass — both are silent:

- **Stale preview server.** Playwright's `reuseExistingServer: !CI` will happily
  test against a preview server that is still running **from before your code
  changes**; ISR pages it has already rendered come back as pre-change HTML and
  any new assertion fails confusingly. If e2e failures show old markup, kill the
  server on port 8787 (`fuser -k 8787/tcp` — verify it actually died with
  `ss -tln | grep 8787`; the workerd child can outlive it), then rerun.
- **Persistent ISR cache.** `.open-next/cache/` survives rebuilds. After a
  killed server, wipe it (`rm -rf .open-next/cache`) so previously rendered
  pages regenerate from the new code. `scripts/bedtime-shots.ts` exists because
  of this pass: it captures the public surfaces with bedtime mode forced on
  (`pnpm exec tsx scripts/bedtime-shots.ts http://localhost:8787`), which the
  regular pipeline could not do — anything near-white on the warm-dark palette
  is a remap gap.

## Review hardening (harden-review-findings, 2026-12-01)

Code-side fixes from the 2026-12-01 code-quality and security review are in the working tree (see `openspec/changes/harden-review-findings/`). Owner follow-ups that code cannot do:

1. **Separate staging backups bucket.** Staging and production both bind `fabaluna-backups`, so the staging Worker can read and delete production exports. Create `fabaluna-backups-staging` (EU jurisdiction), then point the staging `BACKUPS_BUCKET` binding in `wrangler.jsonc` at it. (Exports now omit `session`/`verification` rows and OAuth tokens, which lowers the stakes but does not remove them.)
2. ~~**Custom audio domain.** The CSP allows `media-src https://*.r2.dev` (every r2.dev bucket; r2.dev is rate-limited and not meant for production). Attach a custom domain to the public audio bucket (e.g. `audio.fabaluna.com`), switch the audio base URL to it and narrow `media-src` to that host.~~ **Done (2026-12-03) as `media.fabaluna.com`** — fix-site-review-findings shipped the domain, cache rule, secret/variable cutover and the narrowed CSP; see status-log entry "media.fabaluna.com cutover".
3. **GitHub `production` environment:** add required reviewers (repo Settings → Environments → production). The "Deploy production" workflow now runs only from `main` and only when the `confirm` input is exactly `deploy dark production` (it builds DARK, which de-indexes a launched site).
4. **Native-review sign-off is now enforced at publish.** Every language version (English included) publishes as `beta` (noindex, "beta" label) unless `pnpm pipeline publish ... --reviewed-by <name>` is passed; the sign-off is recorded in `reviewed_by`/`reviewed_at` and kept on later re-publishes. Re-applying text (`retell --apply`, `localize --apply`) clears the sign-off and returns the version to draft. Titles published before this change (`hansel-and-gretel`, `cinderella` en + de on production) have no recorded reviewer (the old pipeline never wrote one): they stay `published` as they are, but the next publish without `--reviewed-by` turns them `beta`. Re-publish each with `--reviewed-by` (e.g. `--reviewed-by Sandmann` for German) to record the sign-off.
5. **Production confirmation.** Mutating `pnpm pipeline` / `pnpm email` / `pnpm metrics` commands against production ask for the environment name on a TTY; pass `--yes` in non-interactive use.
6. **`/dev` pages** now 404 on production (they render only in development and on staging). The Phase 5 device checklist's `/dev/stream-test` step therefore runs on staging; C13 task 5.4's "against production" wording needs that adjustment.
7. **New rate-limit binding** `LISTEN_LIMITER` (60 requests / 60 s per IP on `/api/listen`) deploys with the next Worker deploy; no dashboard step.

## Site review fixes (fix-site-review-findings, 2026-12-02)

Code-side fixes from the 2026-12-02 five-area review are in the working tree (`openspec/changes/fix-site-review-findings/`). Owner steps, **in this order**:

1. **Zone (Cloudflare dashboard).** (a) ~~Single Redirect: `www.fabaluna.com/*` → `https://fabaluna.com/${1}`, 301.~~ **Done (2026-12-03)** via the API (ruleset phase `http_request_dynamic_redirect`; verified live). (b) ~~Attach the custom domain `media.fabaluna.com` to the public audio bucket and add a Cache Rule for that host (Edge TTL 1 year, Browser TTL 1 year; files are versioned by `?v=`).~~ **Done (2026-12-03)** via the API (R2 custom domain + `http_request_cache_settings` rule, both verified live).
2. **Cover sizes BEFORE the page code deploys.** The pages now reference a 768 px cover. For every published cover, staging first, then production: `pnpm pipeline cover --backfill-sizes` (per story and language). Skipping this gives phones a 404 for the 768 entry.
3. **German slugs.** `pnpm pipeline rename-slug <old> <new> --lang de --dry-run`, then without `--dry-run`, staging first, using the confirmed map in `design.md` Decision 1. Verify the page, its sitemap entry, hreflang and the cover.
4. **Migrations.** `0009` (two indexes) and `0010` (`story_i18n.published_at` / `updated_at`, backfilled from the story's dates) apply with the normal deploy.
5. **Media host cutover.** ~~Set `PUBLIC_AUDIO_BASE_URL=https://media.fabaluna.com` (staging, then production secrets) and build with the repository variable `CSP_MEDIA_ORIGINS=https://media.fabaluna.com`, which narrows `media-src`/`img-src` from the `*.r2.dev` wildcard. Check a cover, an audio file and the podcast feed on staging first.~~ **Done (2026-12-03)** — secrets put on both environments, variable set, `deploy-staging.yml` build gained the variable, staging + production (dark dispatch, run 47071131091) verified: covers, audio and feed all serve from `media.fabaluna.com` under the narrowed CSP; site stays dark.
6. **Launch variable.** At C13 5.2 set the repository variable `PRODUCTION_LAUNCHED=true`. The "Deploy production" workflow then builds with indexing on and the confirm phrase becomes `deploy production`; it fails the run if the live `robots.txt` still says `Disallow: /`.
7. **Secrets.** ~~`EMAIL_UNSUBSCRIBE_SECRET` in staging and production.~~ **Done (2026-12-04)** — production's dedicated secret set via `wrangler secret put` (previously the `BETTER_AUTH_SECRET` fallback); staging's existed since 2026-11-28. After Paddle and Google callbacks move to the apex domain, set `workers_dev: false` (until then `*.workers.dev` answers with a 301 to the canonical host, except webhooks and OAuth callbacks).
8. **New rate-limit bindings** `STREAM_LIMITER` and `DATA_LIMITER` deploy with the Worker; no dashboard step.
9. **Search Console / Bing:** submit `https://fabaluna.com/sitemap.xml` (the index; the per-language sitemaps stay as they are).
