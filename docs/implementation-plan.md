# Fabaluna — Implementation Plan

**Date:** 2026-11-26 · **Version:** v1.1 (2026-12-01 drift audit) · **Status:** Stage 1 complete (2026-12-04, fabaluna.com launched; C13 archived) — gate G1 measuring until ~2027-01-01
**Relationship to other documents:** [`new-site-plan.md`](new-site-plan.md) says _what_ we build and _why_. This document says _how_ and _in what order_. Where the two disagree, the site plan wins on product questions and this document wins on technical ones.
**Requirements live in OpenSpec:** `openspec/specs/` holds the product contract; `openspec/changes/` holds the work in progress. This plan is the map between them (§9, §10).

---

## 1. How the work is organised

1. The roadmap in the site plan (§10) has seven stages with gates G0–G3. Each stage here is split into **changes**: units of work small enough to propose, build, verify and archive in a few days.
2. Each change is an OpenSpec change (`/opsx-propose <name>` → `/opsx-apply` → `/opsx-verify` → `/opsx-archive`). The change names in §10 are the names to use.
3. A gate is a stop/continue decision made on measured data. **No change from a later stage starts before the gate of the previous stage passes.** The one exception is content production, which runs continuously.
4. Two tracks run in parallel: the **code track** (§10) and the **owner track** (§11): accounts, legal, recruiting test families, reviewers. Stage 0 is limited by the owner track, not by code.

---

## 2. Ground rules

### 2.1 Constraints carried from the site plan

These are also in `AGENTS.md` and in the baseline specs. They apply to every change.

| Rule                                                                                                                    | Source                     |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Classic stories only, from the verified public-domain catalog; fresh retelling, never a verbatim or modern-edition copy | site plan §2.3, catalog §7 |
| A language is indexed only after a native reviewer signs it off; otherwise `noindex` + "beta"                           | site plan §2.5             |
| Every published episode passes the audio quality bar; "Narrated by AI voices" label everywhere                          | site plan §2.4, §9         |
| Paid audio leaves the private bucket only through the Worker after an entitlement check                                 | site plan §6.1, §9         |
| No nonce-based CSP on public pages (it disables ISR)                                                                    | site plan §9               |
| Accounts are for adults; no child profiles, no third-party trackers, no ads                                             | site plan §9               |
| Prices and entitlements are decided on the server                                                                       | site plan §9               |
| Estonian is never offered                                                                                               | site plan header           |

### 2.2 Pending owner decisions and how the build stays unblocked

| Decision (site plan §1.2)                                                                        | Needed by                                                   | How the code avoids waiting                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A** — pricing (€24/year + €2.99/month vs flat €2/month) — **decided 2026-11-26: yearly-first** | `add-validation-landing` (the price shown to test families) | Plans are rows in a server-side config table (`plan` id, interval, provider price id, display price per currency). No price is hard-coded.                                                           |
| **B** — payment provider (Paddle vs Stripe Managed Payments) — **decided 2026-11-26: Paddle**    | `add-subscription-checkout`                                 | A provider-neutral billing interface (§7.6). The Stage 0 spike implements the Paddle sandbox adapter because its sandbox is self-serve and Paddle is a candidate either way; this does not decide B. |
| **C** — languages (demand-led vs 50+)                                                            | `add-localization-workflow`                                 | The gating rule (indexed only when reviewed) is the same under both outcomes, so the data model and routing do not change.                                                                           |
| **D** — on-demand audio (restricted, deferred)                                                   | Stage 6                                                     | Not built before Stage 6 under either outcome.                                                                                                                                                       |

### 2.3 New decisions this plan needs from the owner

**Decided by the owner on 2026-11-26:** **E** — localize URL path segments. **F** — GitHub private repository with GitHub Actions (repository created; task 1.2 executed). **G** — accepted: paid waitlist through whichever provider approves first.

|       | Decision                                                                                      | Needed by                                           | Recommendation                                                                                                                                 |
| ----- | --------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **E** | Localize the URL path segment (`/de/geschichten/…`) or keep `/de/stories/…`                   | `add-story-pages` (URLs are permanent after launch) | Localize. It is implemented as a validated route parameter (§7.1), so it costs little and needs no middleware.                                 |
| **F** | Git host and CI                                                                               | `add-platform-foundation`                           | GitHub private repository with GitHub Actions (the unejutumaa plugin already lives on GitHub).                                                 |
| **G** | How test families pre-pay in Stage 0 if the payment provider has not approved the account yet | `add-validation-landing`                            | A paid waitlist through whichever provider approves first; if none has, record a signed commitment and count it separately from real payments. |

---

## 3. Technology stack

Versions are the latest published on npm on 2026-11-26. Pin exact versions in `package.json` at scaffold time and upgrade deliberately.

| Layer                | Choice                                         | Version                           | Notes                                                                                                                                                                                                                          |
| -------------------- | ---------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Runtime (local, CI)  | Node.js                                        | 22 LTS (22.18 installed)          | Next.js 16 needs ≥ 20.9                                                                                                                                                                                                        |
| Package manager      | pnpm                                           | 9.15.9 installed; 12.x is current | Pin with the `packageManager` field                                                                                                                                                                                            |
| Framework            | Next.js (App Router)                           | 16.4.6                            | Classic ISR model; `cacheComponents` stays off (§7.2)                                                                                                                                                                          |
| UI                   | React                                          | 19.3.1                            |                                                                                                                                                                                                                                |
| Cloudflare adapter   | `@opennextjs/cloudflare`                       | 1.20.19                           | Requires `next >= 16.4.5` and `wrangler ^4.148`                                                                                                                                                                                |
| Deploy tooling       | wrangler                                       | 4.168.0                           |                                                                                                                                                                                                                                |
| Language             | TypeScript                                     | 7.0.2                             | New major (native compiler). Verify Next.js and drizzle-kit work with it during scaffolding; otherwise pin the last 6.x                                                                                                        |
| Database             | Cloudflare D1 + `drizzle-orm` / `drizzle-kit`  | 0.45.4 / 0.31.11                  |                                                                                                                                                                                                                                |
| Auth                 | `better-auth` + `@better-auth/drizzle-adapter` | 1.7.28                            | The Drizzle adapter is a separate package; the CLI is `npx auth@latest generate`                                                                                                                                               |
| i18n (UI strings)    | `next-intl`                                    | 4.16.2                            | Used without middleware (§7.1)                                                                                                                                                                                                 |
| Styling              | Tailwind CSS                                   | 4.3.5                             | System font stack, no web-font download                                                                                                                                                                                        |
| Validation           | zod                                            | 4.6.7                             | Request bodies, webhook payloads, pipeline artifacts                                                                                                                                                                           |
| Lint and format      | Biome                                          | 2.6.9                             | One tool instead of ESLint + Prettier                                                                                                                                                                                          |
| Unit tests           | Vitest                                         | **4.1.x**                         | `@cloudflare/vitest-plugin` 1.9.2 requires `vitest ^4.1` (the plan's original `@cloudflare/vitest-pool-workers` name is not the shipped package); do not install Vitest 5 until the pool supports it                           |
| End-to-end tests     | Playwright                                     | 1.65.1                            |                                                                                                                                                                                                                                |
| Email                | Resend                                         | 6.40.0                            | Magic links, weekly email — plain `fetch` against the HTTP API, no SDK (removed in the Stage 0 spike). Decided 2026-11-29: keep Resend through launch; a post-G1 change may move magic links to Cloudflare Email Sending (§13) |
| Payments (if Paddle) | `@paddle/paddle-node-sdk`, `@paddle/paddle-js` | 3.12.0, 1.6.6                     | Signature check is implemented with Web Crypto, not the SDK (§7.6)                                                                                                                                                             |
| Speech               | `@elevenlabs/elevenlabs-js`                    | 2.80.0                            | Pipeline only; never imported by the web app                                                                                                                                                                                   |
| Audio tools          | ffmpeg                                         | 6.1.1 installed                   | Pipeline only                                                                                                                                                                                                                  |
| Pipeline CLI         | `tsx`, `commander`                             | 4.23.15, 15.1.0                   |                                                                                                                                                                                                                                |

---

## 4. Repository layout

One package at the repository root. A monorepo adds configuration cost with no benefit for one developer, and the pipeline needs to share the database schema and the script format with the web app.

```
fabaluna/
├── AGENTS.md                    project context for AI sessions
├── docs/                        plans and research
├── openspec/                    specs/ (contract) and changes/ (work)
├── src/
│   ├── app/
│   │   ├── page.tsx             language chooser
│   │   ├── [lang]/              localized public pages (ISR)
│   │   ├── account/             signed-in area (dynamic, localized /{lang}/account)
│   │   ├── admin/               Stage 4 (dynamic, Cloudflare Access)
│   │   └── api/
│   │       ├── auth/[...all]/   better-auth handler
│   │       ├── stream/[assetId]/  paid audio
│   │       ├── webhooks/[provider]/
│   │       ├── listen/          batched listen events
│   │       ├── admin/revalidate/  token-protected, called by the pipeline
│   │       └── health/
│   ├── components/              analytics/, player/, seo/, story/
│   ├── db/                      schema/, client.ts, queries/
│   ├── lib/                     accounts/, analytics/, audio/, auth/, backup/, billing/, email/, entitlement.ts, i18n/, jobs/, pipeline/, player/, seo/ (env access via getCloudflareContext; no env.ts)
│   └── messages/                en.json, de.json, … (UI strings)
├── pipeline/                    Node-only CLI: cli.ts, steps/, providers/, prompts/
├── drizzle/                     generated SQL migrations
├── tests/                       Vitest
├── e2e/                         Playwright
├── scripts/                     check-bundle-size.ts, seed.ts
├── public/                      _headers, icons (the PWA manifest is src/app/manifest.ts)
├── worker.ts                    custom Worker entry (added when a cron handler is needed)
├── wrangler.jsonc · open-next.config.ts · next.config.ts · drizzle.config.ts · biome.json
```

Rule: nothing under `src/` may import from `pipeline/`. The pipeline may import `src/db/schema` and shared types. This keeps ffmpeg wrappers and the ElevenLabs SDK out of the Worker bundle.

---

## 5. Environments and Cloudflare resources

| Environment    | URL                                                                                                                            | Data                      | Payments | Indexing                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------- | -------- | ------------------------------- |
| **local**      | `localhost:3000` (`next dev`) and `pnpm preview` (workerd)                                                                     | Local D1 and R2 emulation | Sandbox  | —                               |
| **staging**    | `staging.fabaluna.com` (live since 2026-11-27; `fabaluna-web-staging.siim-531.workers.dev` kept for the webhook/callback URLs) | Own D1 and R2             | Sandbox  | Blocked                         |
| **production** | `fabaluna.com` (live since 2026-11-27; `www` serves the same Worker)                                                           | Own D1 and R2             | Live     | Blocked until `launch-free-mvp` |

Staging and production share nothing: separate databases, buckets and secrets, selected with `--env`.

Staging resources take the suffix `-staging`; production keeps the unsuffixed base names (`fabaluna-db`, `fabaluna-public`, …). The Worker is `fabaluna-web-staging` in staging and `fabaluna-web` in production.

| Resource          | Base name          | Binding                          | Notes                                                                                                          |
| ----------------- | ------------------ | -------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Worker            | `fabaluna-web`     | —                                | Workers Paid plan (10 MiB compressed limit)                                                                    |
| D1 (application)  | `fabaluna-db`      | `DB`                             | **Create with `--jurisdiction=eu`.** It holds personal data, and jurisdiction cannot be changed after creation |
| D1 (tag cache)    | `fabaluna-tags`    | `NEXT_TAG_CACHE_D1`              | OpenNext on-demand revalidation; kept apart from application data                                              |
| R2 (ISR cache)    | `fabaluna-cache`   | `NEXT_INC_CACHE_R2_BUCKET`       | Rendered pages; contains no personal data                                                                      |
| R2 (public)       | `fabaluna-public`  | `PUBLIC_BUCKET`                  | Free audio, covers. Custom domain `audio.fabaluna.com` in production                                           |
| R2 (private)      | `fabaluna-private` | `PRIVATE_BUCKET`                 | Paid audio, masters, segments, scripts. No public access, no custom domain                                     |
| R2 (backups)      | `fabaluna-backups` | `BACKUPS_BUCKET`                 | D1 exports. EU jurisdiction (contains personal data)                                                           |
| Durable Object    | `DOQueueHandler`   | `NEXT_CACHE_DO_QUEUE`            | OpenNext time-based revalidation queue                                                                         |
| Service binding   | self               | `WORKER_SELF_REFERENCE`          | Required by OpenNext; must match the Worker name of each environment                                           |
| Rate limiting     | —                  | `AUTH_LIMITER`, `STREAM_LIMITER` | Added with accounts and paid streaming                                                                         |
| Turnstile         | —                  | site key + secret                | Added with the landing page and accounts                                                                       |
| Cloudflare Access | —                  | —                                | Protects `/admin` (Stage 4)                                                                                    |
| KV                | —                  | —                                | Not created until something needs it                                                                           |

---

## 6. Data model

The sketch in site plan §6.2 is the target. It is created in steps so that each migration is exercised by real code.

| File (logical) | Change                      | Tables / columns                                                                                                                                                                  |
| -------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0000 (0001)    | `add-platform-foundation`   | better-auth tables (`user`, `session`, `account`, `verification`); minimal `stories`, `story_i18n`, `chapters`, `chapter_i18n`, `audio_assets`; `subscriptions`; `webhook_events` |
| 0001 (0002)    | `add-content-model`         | Full content columns; `voices`, `story_cast`, `story_restrictions`; `collections`, `collection_i18n`; SEO/est-minutes/text-version columns; audio provenance; indexes             |
| 0002 (0003)    | `add-seo-base`              | `stories.original_author`                                                                                                                                                         |
| 0003 (0004)    | `add-pipeline-cli`          | `story_i18n.edited_by`; `audio_assets.approved_by`, `approved_at`                                                                                                                 |
| 0004 (0005)    | `add-listen-tracking`       | `listen_events`, `listen_rollups`, `listen_user_days`, `language_revenue`                                                                                                         |
| 0005 (0006)    | `add-free-accounts`         | `favorites`, `progress`, `email_preferences`                                                                                                                                      |
| 0006 (0007)    | `add-weekly-email`          | `email_preferences.last_emailed_at`                                                                                                                                               |
| 0007 (0008)    | `launch-free-mvp`           | `cron_heartbeats`                                                                                                                                                                 |
| 0008 (0009)    | `add-subscription-checkout` | `subscriptions.provider_customer_id`; a webhook dead-letter table (projected — the plan catalog lives in code, not a `plans` table)                                               |

Rules:

- Schema is defined in `src/db/schema/*.ts`. Migrations are generated with `drizzle-kit generate`, committed, and applied with `wrangler d1 migrations apply fabaluna-db --env <env> --remote`. Never edit an applied migration.
- A tale is a story with exactly one chapter. There is no separate table for tales.
- Timestamps are integers (Unix milliseconds, UTC). IDs are text (ULID), generated in the application.
- D1 has no interactive transactions. Multi-statement writes use `db.batch()`, which is atomic.
- Before launch the schema may change freely. After `launch-free-mvp`, migrations must be backward compatible with the previously deployed Worker, because the migration runs before the deploy.

---

## 7. Technical decisions

### 7.1 Routing and languages

- `/` is a static language chooser. Public pages live under `/[lang]/…`. The `lang` parameter is validated against the list of enabled languages; anything else returns 404.
- **No middleware / `proxy.ts`.** OpenNext's support for Next.js 16 `proxy.ts` is experimental, and on-demand ISR requests bypass it anyway. Everything middleware would do is done in layouts, route handlers and static pages.
- Localized path segments (decision E) are a validated route parameter: `/[lang]/[section]/[slug]`, where `section` must equal the configured word for that language (`stories`, `geschichten`), otherwise 404.
- UI strings use `next-intl` with one JSON file per language and `setRequestLocale` for static rendering. Story content comes from D1, never from message files.

### 7.2 Rendering and caching

- Public pages are **ISR generated on first request**, not at build time: `generateStaticParams` returns an empty array and `dynamicParams` stays enabled. Reason: `next build` runs against local bindings and cannot see production content, and content is published by the pipeline, not by deploys.
- Data access inside ISR pages uses `getCloudflareContext({ async: true })`; a new Drizzle client is created per request (no global client).
- Invalidation is on demand: publishing calls `POST /api/admin/revalidate`, which calls `revalidateTag(tag, "max")` (the single-argument form is deprecated in Next.js 16). Tags: `story:<id>`, `lang:<lang>`, `catalog:<lang>`. (Amendment: the podcast feed ships force-dynamic without the `feed:<lang>` tag — recorded in `src/app/[lang]/podcast.xml/route.ts`; the tag + ISR is the upgrade path.)
- Time-based revalidation is used only for pages that change by the clock (home page "tonight's story").
- OpenNext configuration follows the documented "small site" recipe: R2 incremental cache, Durable Object queue, D1 tag cache. The regional cache and automatic cache purge are **not** enabled at first: purge needs a zone and API token, and without the regional cache it is not required. Revisit when traffic justifies it.
- A new deploy starts with a cold page cache; pages regenerate on first visit.
- `/account`, `/admin` and all `/api/*` routes are dynamic and never cached.

### 7.3 Data access

- Web app: `drizzle-orm/d1` through the `DB` binding.
- Pipeline (runs on a laptop): content tables through a typed D1 REST client (the assumed "Drizzle HTTP driver" does not exist in drizzle-orm 0.45.4 — answered by add-pipeline-cli design decision 1: `pipeline/io/d1-rest.ts`), files through the R2 S3-compatible API. The publish step calls the Worker's revalidate endpoint.

### 7.4 Authentication

- better-auth with the Drizzle adapter (`provider: "sqlite"`), magic link plugin (Resend) and Google sign-in.
- The auth instance is created **per request**, because the D1 binding exists only inside a request. A separate CLI-only config file is used to generate the auth schema once; the generated schema is committed.
- Magic links expire after 5 minutes (library default) and are single use.
- Sessions are database sessions in D1 with an HTTP-only, `Secure`, `SameSite=Lax` cookie. The stream endpoint is same-origin so that the `<audio>` element sends the cookie.
- Turnstile protects sign-up and sign-in forms; the Workers rate-limiting binding protects the auth endpoints.

### 7.5 Audio delivery

|         | Free audio                                                        | Paid audio                                 |
| ------- | ----------------------------------------------------------------- | ------------------------------------------ |
| Storage | Public bucket                                                     | Private bucket                             |
| URL     | `https://audio.fabaluna.com/<lang>/<story>/<n>.<hash>.mp3`        | `/api/stream/<assetId>`                    |
| Access  | Anyone                                                            | Signed-in user with an active subscription |
| Caching | `public, max-age=31536000, immutable` (content-hashed file names) | `private`                                  |

The stream handler: look up the asset → if the chapter is free, redirect to the public URL → otherwise require a session and entitlement (401 / 403 as JSON) → read from the private bucket with the request's `Range` header → answer `206` with `Content-Range`, `Accept-Ranges: bytes`, `Content-Length`, `ETag`. It must also answer `HEAD` and the `bytes=0-1` probe that iOS Safari sends before playing. The body is passed through as a stream, so it uses almost no CPU time.

Published file format: MP3, mono, 44.1 kHz, constant bitrate 96 kbps (about 0.7 MB per minute; a 10-minute episode is about 7 MB). Constant bitrate keeps byte-range seeking accurate, and MP3 is what podcast apps and Yoto / Creative-Tonie uploads accept.

### 7.6 Billing

One interface, one adapter per provider:

```ts
interface BillingProvider {
	verifyWebhook(rawBody: string, headers: Headers): Promise<boolean>;
	parseEvent(rawBody: string): BillingEvent; // normalized: id, type, occurredAt, subscription fields
	createCheckout(input: { userId: string; planId: string }): Promise<CheckoutSession>;
	customerPortalUrl(subscription: Subscription): Promise<string>;
}
```

Webhook handling rules (the same for every provider):

1. Read the **raw** body; verify the signature before parsing. For Paddle: header `Paddle-Signature: ts=…;h1=…`, HMAC-SHA256 over `ts + ":" + rawBody` with the destination's secret, compared in constant time, timestamp tolerance of a few seconds.
2. Insert the provider's event id into `webhook_events` (unique). If it already exists, answer 200 and stop.
3. Apply the event only if its `occurredAt` is newer than the subscription row's last applied event. Providers do not guarantee delivery order.
4. Answer within 5 seconds. The work is one D1 batch, so it is done inline.
5. The webhook path is excluded from bot protection in the WAF.

Entitlement is one function, `isEntitled(userId)`, used by the stream endpoint, the download endpoint and the page UI. Nothing else decides access.

### 7.7 Content pipeline

The proven shape from the unejutumaa.ee plugin (`includes/class-abs-cpt.php`) is ported to TypeScript:

| Plugin (PHP, Estonian, jutusta.ee)                                                                                                            | Fabaluna pipeline                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ajax_generate_audio`: LLM turns the story into `{lines: [{speaker, tone, pause_after_ms, text}]}`; allowed speakers are listed in the prompt | Same script format, validated with zod; speakers come from the story's cast sheet                                                                          |
| `ajax_generate_line_audio`: one TTS request per line, 3 attempts, 2 s apart, WAV validated by its header                                      | Same retry policy; two generation modes compared in the spike: line by line, and ElevenLabs Text to Dialogue in chunks of ≤ 2,000 characters               |
| `ajax_merge_audio`: concatenates PCM with silence from `pause_after_ms` (capped at 5 s), per-speaker gain                                     | ffmpeg concat with the same pause rule, then two-pass `loudnorm` to −16 LUFS, true peak ≤ −1.5 dB, fade-out, MP3 encode                                    |
| Script and line files kept so one line can be redone                                                                                          | Script and every segment kept in the private bucket; re-merge after fixing one line                                                                        |
| —                                                                                                                                             | New: speech-to-text check of every episode against its script; cast sheet per story and language; pronunciation list per language; cost recorded per asset |

Commands (final shape, built by `add-pipeline-cli` — §10's original C02 spike was never proposed as a separate change and its scope landed here):

```
pnpm pipeline source   <story>            fetch the PD source text, record the reference
pnpm pipeline retell   <story>            LLM retelling to the story bible → draft for the owner to edit
pnpm pipeline localize <story> --lang de  localization sheet + translation → review queue
pnpm pipeline script   <story> --lang en  speaker script using the cast sheet
pnpm pipeline voice    <story> --lang en  TTS → segments
pnpm pipeline master   <story> --lang en  merge, loudness, encode
pnpm pipeline qa       <story> --lang en  speech-to-text comparison, loudness, silence, duration
pnpm pipeline publish  <story> --lang en  upload, write D1, revalidate page, sitemap and feed
pnpm pipeline status                      what is waiting at which step, and what it has cost
```

Every step is resumable and idempotent: it reads and writes artifacts keyed by story, language, chapter and text version, and skips work whose inputs have not changed. ElevenLabs output is not deterministic, so "same input" never triggers regeneration by itself; only an explicit `--redo` does.

ElevenLabs specifics confirmed in the documentation: at most 10 distinct voices per dialogue request; `previous_request_ids` (up to 3) to keep continuity across chunks; up to 3 pronunciation dictionaries per request; WAV/PCM at 44.1 kHz needs the Pro tier, so on a lower tier the segments are MP3 192 kbps; an EU data-residency API host exists.

### 7.8 Listening analytics

- The player batches events and sends them with `navigator.sendBeacon` to `/api/listen`: started, 25/50/75% reached, completed, seconds listened.
- Anonymous events carry no identifier that survives the page session. Signed-in events carry the user id.
- Events are written to D1 and rolled up nightly by a scheduled handler (this is when `worker.ts`, the custom Worker entry, is introduced). Raw events are deleted after the rollup window.
- Page analytics: Cloudflare Web Analytics (cookieless). No other client-side analytics.

### 7.9 Security headers

- `next.config.ts` `headers()` covers pages and API routes; `public/_headers` covers static assets (the Worker does not run in front of them).
- Public pages: a CSP without nonces, `frame-ancestors 'none'`, HSTS, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff`, a restrictive `Permissions-Policy`.
- **What "without nonces" costs:** the App Router emits inline scripts, so the nonce-free policy that Next.js documents is `script-src 'self' 'unsafe-inline'`. On public pages the CSP therefore does not block injected inline scripts; its value there is in the other directives (`frame-ancestors`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, and restricted `connect-src`, `img-src`, `media-src`). Public pages render only our own reviewed content and accept no user-generated content, which is why this trade is acceptable. Next.js has an experimental hash-based alternative (`experimental.sri`); evaluate it after launch, not before.
- `/admin` and `/account` use a strict nonce-based CSP. They are dynamic anyway, and they are where user input and payment live.
- The checkout overlay needs the provider's script and frame hosts in the CSP; add them only on pages that open checkout.

### 7.10 Images

Covers are produced by the pipeline's `cover` command (`add-story-covers`), a separate track that never blocks publishing:

- **The image:** one **square** PNG master per (story, language) and per (book episode, language), generated by `openai/gpt-image-2.6-sunburst` through OpenRouter's Image API. It carries the title in the cover's language (for episodes, the book title and the episode title) and the author line "fabaluna.com".
- **The title check:** a vision model reads the text back. After `COVER_TITLE_RETRIES` misspellings, the title is drawn in code on a text-free picture.
- **Approval:** a person approves each cover against the story's trademark checklist (`pipeline/covers/<slug>.json`), in the series style (`pipeline/styles/<id>.json`).
- **Published files:** the master is encoded into `covers/<lang>/<slug>[-e<NN>]-{512.webp,1200.webp,1400.jpg,og.jpg}` in the public bucket. The `og` file is 1200×630 with the whole square on a blurred band, so the title is never cropped.
- **D1 decides:** the site shows a cover only when D1 records one (`story_i18n` / `chapter_i18n.cover_version`); there is no R2 HEAD check. Every URL carries `?v=<cover_version>`, so a replaced cover shows at once. Episode pages fall back to the book cover, then to the default card.
- **No `next/image`:** pages render a plain `<img>`. The `IMAGES` binding stays declared per the OpenNext image howto for the day transformations are worth their cost.

---

## 8. Quality and testing

| Level                  | Tool                                      | What it covers                                                                                                                            |
| ---------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Static                 | `tsc --noEmit`, Biome                     | Types, lint, formatting                                                                                                                   |
| Unit                   | Vitest                                    | Entitlement, webhook verification and ordering, range-header parsing, script validation, pause/merge math, word-difference scoring for QA |
| Worker runtime         | Vitest with `@cloudflare/vitest-plugin`   | Route handlers against local D1 and R2: stream (200/206/401/403), webhooks (valid, invalid, duplicate, out of order), listen events       |
| End to end             | Playwright against `pnpm preview`         | Sign-in, play a tale, hit the paywall, checkout in sandbox, play a paid episode                                                           |
| Manual on real devices | iPhone (Safari) and Android (Chrome)      | Lock-screen playback and controls, seeking, sleep timer, resume. A checklist is kept in `docs/spikes/` and re-run before each stage gate  |
| Audio                  | Pipeline `qa` step + human listen-through | Every episode, before publication                                                                                                         |

`pnpm check` runs typecheck, lint, unit tests, the edge-runtime check and the bundle-size check. CI runs `pnpm check` and a build on every push; end-to-end tests run before a production deploy.

**Bundle budget:** the compressed Worker must stay under 10 MiB. CI fails above 7 MiB so that there is room to react.

**Definition of done for a change:** all tasks checked · `pnpm check` green · `openspec validate <change> --strict` passes · deployed to staging and verified there · manual checklist run if the change touches playback, payment or auth · change archived.

---

## 9. OpenSpec conventions and spec map

### 9.1 Conventions

- **`openspec/specs/` is the product contract, written before the code.** A requirement there is binding on every change, whether or not it is implemented yet. §9.2 says which change implements which capability; `openspec/changes/archive/` shows what is done.
- A change that implements baseline requirements without altering them needs no delta for them. It **adds** requirements for behaviour the baseline does not cover and **modifies** baseline requirements when a decision changes (for example, when decision A fixes the plans).
- Specs state behaviour, not technology. "Paid audio is served only after an entitlement check" belongs in a spec; "use `drizzle-orm/d1`" belongs in a design.
- Validation limits to respect: requirement text ≤ 500 characters and containing SHALL or MUST; every requirement has at least one `#### Scenario:`; a change's "Why" is 50–1,000 characters; at most 10 deltas per change.

### 9.2 Spec map

| Capability (`openspec/specs/<name>`)                | What it governs                                                           | First implemented by      | Completed by                                                                                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content-catalog`                                   | PD sourcing, story types, publication states                              | `add-content-model`       | `add-pipeline-cli`; how-made section: `refine-chooser-front-door`; home heading + hubs: `fix-site-review-findings`                                         |
| `editorial-format`                                  | Story bible: lengths, recap, calm ending, "about this tale", labels       | `add-pipeline-cli`        | `add-story-covers`; narration statement + reviewer line: `fix-site-review-findings`                                                                        |
| `localization`                                      | Language gating, slugs, hreflang, localization sheets                     | `add-story-pages`         | `add-localization-workflow`; front-door chooser: `refine-chooser-front-door`                                                                               |
| `audio-narration`                                   | Script format, cast consistency, loudness, speech-to-text check, sign-off | `add-pipeline-cli`        | `add-audio-bookends`                                                                                                                                       |
| `content-pipeline`                                  | Pipeline steps, resumability, cost records, publishing                    | `add-pipeline-cli`        | `add-audio-bookends`                                                                                                                                       |
| `access-model`                                      | What is free, what needs a subscription                                   | `add-story-pages`         | `add-paid-streaming`                                                                                                                                       |
| `audio-delivery`                                    | Public vs private delivery, range requests                                | `add-platform-foundation` | `add-paid-streaming`                                                                                                                                       |
| `player`                                            | Lock-screen playback, sleep timer, autoplay, resume                       | `add-audio-player`        | `add-paid-streaming` (C15: offline episodes); bedtime music: `add-audio-bookends`; resume visibility + skip controls: `fix-site-review-findings`           |
| `accounts`                                          | Sign-in, favorites, resume across devices, deletion                       | `add-platform-foundation` | `add-weekly-email`; recent-sign-in deletion: `fix-site-review-findings`                                                                                    |
| `billing`                                           | Checkout, webhooks, subscription state                                    | `add-platform-foundation` | `add-subscription-checkout`                                                                                                                                |
| `seo-discovery`                                     | Indexable pages, structured data, sitemaps, podcast feed                  | `add-story-pages`         | `add-story-covers`; policy retelling rules: `refine-chooser-front-door`; canonical host, story facts, llms.txt, crawler groups: `fix-site-review-findings` |
| `listening-analytics`                               | Listen events, rollups, gate metrics                                      | `add-listen-tracking`     | `add-listen-tracking`                                                                                                                                      |
| `privacy-security`                                  | Trackers, identifiers, headers, secrets, admin access                     | `add-platform-foundation` | `add-admin-content-ui`                                                                                                                                     |
| `admin`                                             | Roles, review queues, per-line regeneration                               | `add-admin-content-ui`    | `add-review-queues`                                                                                                                                        |
| `platform-foundation` _(added by the first change)_ | Deployment, environments, ISR, migrations, CI                             | `add-platform-foundation` | `launch-free-mvp` (12 requirements); health + revalidate-expiry + deploy guard: `fix-site-review-findings`                                                 |

---

## 10. Work breakdown

Effort is in working days for one developer and excludes content production and waiting time. Weeks refer to site plan §10.

### Stage 0 — Validate (weeks 1–3) → gate G0

| #   | Change                                                                                                                                                                                                                                                                                                                                                                                         | Scope                                                                                                                                                                                                                                                                                                                                                                | Depends on                                                 | Days |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---- |
| C01 | `add-platform-foundation`                                                                                                                                                                                                                                                                                                                                                                      | Repository toolchain; Cloudflare resources; the technical spike of site plan §6.5 built as a walking skeleton: ISR page from D1 with on-demand revalidation, magic-link and Google sign-in, sandbox webhook updating a subscription row, range-capable stream of a private file, bundle budget, CI                                                                   | Owner: Cloudflare, Resend, Google, Paddle sandbox accounts | 4–5  |
| C02 | `add-audio-pipeline-spike` — **never proposed; absorbed by C05** (`add-pipeline-cli` carries the first-title comparison report)                                                                                                                                                                                                                                                                | Pipeline skeleton; produce 3 tales + Oz episodes 1–5 in EN and DE; compare Eleven v4 vs v3 and dialogue vs line-by-line; loudness chain; speech-to-text check; cost per finished minute; written comparison report                                                                                                                                                   | ElevenLabs paid plan; LLM provider                         | 5–6  |
| C03 | `add-validation-landing` — **partially owed** (the legal-pages portion shipped 2026-12-01 via `add-legal-pages` — terms/privacy/refund/imprint live, archived, `legal` capability +6 requirements; the landing page with offer/price/pre-order and the private blind listening-test pages are **dropped** — owner decision 2026-12-04 to accept live G1/G2 data instead, see G0 outcome below) | Landing page with the offer, the price and a pre-order; private listening-test pages (our episode vs a human-read reference, blind) with a feedback form; legal pages ✅ (the pages themselves; the imprint was filled 2026-12-01 with the owner's registered details — SeoWeb OÜ, registry 12629973, VAT EE102203190 — the owner's review of the copy remains open) | C01, C02; decisions A and G                                | 3–4  |

C01 and C02 are independent and can be built in either order or interleaved. C02 carries the larger product risk (will parents accept the narration?), and the listening test needs calendar time, so recruiting families (owner track) starts on day one.

**G0** (site plan §3, rows 1–4): ≥ 70% of test families would play our episode at bedtime; most children finish ≥ 2 of 3 tales and ask for the next Oz episode; ≥ 10 of 15 say they would pay and ≥ 5 pre-pay; every technical spike item passes on real devices. If audio fails: change voices or model and retest. If willingness to pay fails: switch to the fallback in site plan §2.2 before building further.

**G0 outcome (owner decision 2026-12-04):** row 4 (technical) met. Rows 1–3 were never run and are replaced by live data: G1's completion and chapter-2 numbers stand in for the listening and engagement tests, and G2's paid conversion stands in for the pre-pay test. The landing-page and blind-listening-test parts of C03 are dropped.

### Stage 1 — Free MVP, English (weeks 4–9) → gate G1

| #   | Change                       | Scope                                                                                                                                                                                                                                                                                                                                       | Depends on                               | Days |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ---- |
| C04 | `add-content-model`          | Full content schema, cast and voices, collections, query layer, seed script                                                                                                                                                                                                                                                                 | C01                                      | 2    |
| C05 | `add-pipeline-cli`           | The spike grown into the production CLI (§7.7): all nine steps, resumable, cost tracking, publish with revalidation                                                                                                                                                                                                                         | C02, C04                                 | 7–9  |
| C06 | `add-story-pages`            | Home, catalog with filters, tale page, book overview, episode page, collection hubs, About and editorial-policy pages, language chooser, UI strings                                                                                                                                                                                         | C04; decision E                          | 6–7  |
| C07 | `add-audio-player`           | The player of site plan §6.4: Media Session, sleep timer with fade, autoplay-next with "stop after this episode", local resume, bedtime mode, installable PWA                                                                                                                                                                               | C06                                      | 5–6  |
| C08 | `add-seo-base`               | Metadata, canonical, hreflang, JSON-LD, per-language sitemaps, robots rules, Open Graph images                                                                                                                                                                                                                                              | C06                                      | 3    |
| C09 | `add-podcast-feed`           | Per-language feed of free tales with AI-narration disclosure                                                                                                                                                                                                                                                                                | C06                                      | 1–2  |
| C10 | `add-listen-tracking`        | Listen events, nightly rollup, the G1 and G2 metric queries                                                                                                                                                                                                                                                                                 | C07                                      | 3    |
| C11 | `add-free-accounts`          | Production sign-in UI, Turnstile, rate limits, favorites, resume across devices, account deletion                                                                                                                                                                                                                                           | C06                                      | 4    |
| C12 | `add-weekly-email`           | Opt-in, weekly "new story" email, one-click unsubscribe                                                                                                                                                                                                                                                                                     | C11                                      | 2    |
| C13 | `launch-free-mvp`            | Production domain, indexing opened for English, Search Console and Bing, monitoring, backup job, device checklist                                                                                                                                                                                                                           | C05–C12; 12–15 tales + 2 books published | 2    |
| —   | `add-dialogue-voice-default` | Dialogue mode becomes the `voice` default (one continuous performance per episode; the 2026-11-30 listen verdict), chunk budget as config, mode-aware mastering, German dialogue sample                                                                                                                                                     | C05                                      | 1    |
| —   | `add-story-covers`           | Pipeline `cover` command: English visual brief, square covers with the title in the image (per language, per book episode), title check with an in-code fallback, series styles + trademark checklists, approval bound to the image; site shows covers from D1 (page image, OG, player, JSON-LD, image sitemap, AI-illustration disclosure) | C05, C08                                 | 3    |
| —   | `add-audio-bookends`         | Spoken intro + goodnight outro per tale/episode (pipeline `bookends` step, approved per language, voiced as separate segments, chain v6); one shared bedtime-music loop (`music` command) played by the player after the story for a parent-chosen length (Off, 5 min – 2 h)                                                                | C05, C07                                 | 2    |

**G1** (four weeks of data): ≥ 50% of tale plays completed; ≥ 30% of book listeners try chapter 2.

### Stage 2 — Paywall (weeks 10–12) → gate G2

| #   | Change                      | Scope                                                                                                                                | Depends on                        | Days |
| --- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | ---- |
| C14 | `add-subscription-checkout` | Plans, checkout, full webhook lifecycle (created, renewed, canceled, paused, payment failed, refunded), entitlement, customer portal | Decisions A, B; provider approval | 6–7  |
| C15 | `add-paid-streaming`        | Locked-episode UI with call to action, hardened stream endpoint with rate limit, MP3 download, offline episodes for subscribers      | C14                               | 4    |
| C16 | `add-account-page`          | Subscription status and management, favorites, listening statistics                                                                  | C14                               | 2    |

Content target before the paywall opens: 20 tales + 4–5 books.

**G2:** ≥ 5% checkout starts per paywall view; ≥ 1% of monthly listeners paying; refunds and failed payments handled end to end.

### Stage 3 — German (weeks 13–17) → gate G3

| #   | Change                      | Scope                                                                                                                                                                    | Depends on            | Days |
| --- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- | ---- |
| C17 | `add-localization-workflow` | Localization sheets, translation and source-language retelling in the pipeline, per-language cast and pronunciation, review states, hreflang clusters, German UI strings | G2                    | 5    |
| C18 | `launch-german`             | German catalog (Grimm from the German originals), feed, imprint, indexing opened for German                                                                              | C17; content reviewed | 2    |

**G3:** German converts at least as well as English.

### Stage 4 — Admin UI (weeks 16–20)

| #   | Change                       | Scope                                                                                                                      | Days |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---- |
| C19 | `add-admin-content-ui`       | Stories and episodes, script editor, per-line regeneration, publish switches, Cloudflare Access plus role check, audit log | 8–10 |
| C20 | `add-review-queues`          | Reviewer role scoped to one language, read-and-listen review screen, comments, approval                                    | 4–5  |
| C21 | `move-pipeline-to-workflows` | The same pipeline code run by Cloudflare Workflows with a Container for ffmpeg, started from the admin UI                  | 5–6  |

### Stage 5 — Nordic languages and Dutch (week 21 onward)

One change per language, `launch-language-<code>`, from a checklist: keyword research → localization sheet → lean set (20 tales + 2 books + 3–5 local classics) → reviewer sign-off → feed → local press. Each is mostly content work (1–2 days of code). The next language starts only if the previous one is on track to repay its launch cost within 6 months.

### Stage 6 — Scale (later)

French and Romanian; text-first Spanish, Italian, Polish; demand-led languages; restricted on-demand audio (decision D); read-along highlighting (uses timings stored since Stage 1); personalization; print/PDF. Not planned in detail until G3.

---

## 11. Owner track (not code)

| When                   | Action                                                                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Day 1                  | Register fabaluna.com, .eu, .app. Create the Cloudflare account, enable Workers Paid, move DNS to Cloudflare                                   |
| Day 1                  | Create a private GitHub repository and push (decision F)                                                                                       |
| Day 1                  | Start recruiting 10–15 test families each for English and German                                                                               |
| Week 1                 | Accounts: ElevenLabs (paid plan, needed for commercial use), Resend (verify the sending domain), Google Cloud OAuth client, Paddle sandbox     |
| Week 1                 | Ask Paddle for under-$10 pricing; ask Stripe whether Managed Payments accepts an Estonian company and covers the target countries (decision B) |
| Week 1                 | Confirm or reject decisions A–D; decide E–G                                                                                                    |
| Week 2                 | Draft terms, privacy policy, refund policy, imprint. Apply to the payment provider as soon as the landing page and legal pages are live        |
| Week 2–3               | Run the listening test and the price test; record results against G0                                                                           |
| Stage 1                | Write the story bible; edit and approve each English master; write the "about this tale" blocks                                                |
| Stage 1                | One legal session: AI Act labelling, COPPA / UK children's code, terms                                                                         |
| Before marketing spend | Trademark clearance and EUIPO application                                                                                                      |
| Before Stage 5         | Find and price a native reviewer for the first Nordic language                                                                                 |

---

## 12. Deployment and operations

- **Deploy:** `pnpm deploy:staging` and `pnpm deploy:prod` run migrations for that environment, then `opennextjs-cloudflare build` and `opennextjs-cloudflare deploy --env=<env>`. The deploy command also populates the page cache; it does this through a temporary helper Worker on `workers.dev`, so if that subdomain is ever put behind Cloudflare Access, the deploy needs a service token.
- **CI (GitHub Actions):** every push runs `pnpm check` and a build; `main` deploys to staging; production deploys are started manually and run the end-to-end tests first.
- **Secrets:** `wrangler secret put … --env <env>` for the Worker; `.env.local` and `.dev.vars` locally (both git-ignored); a `.env.example` lists every variable without values. `NEXT_PUBLIC_*` values are inlined at build time, so they must be present in the build environment.
- **Logs:** Workers observability enabled in `wrangler.jsonc`. No third-party error tracker at first.
- **Spending alerts:** ElevenLabs, the LLM provider, Cloudflare. The pipeline refuses to start a batch whose estimated cost exceeds a configured limit.
- **Backups:** D1 Time Travel for point-in-time recovery, plus a scheduled export of the application database to the backups bucket (added in `launch-free-mvp`). Masters, segments and scripts in the private bucket are the source of truth for audio; published MP3s can be rebuilt from them.
- **Rollback:** `wrangler rollback` to the previous Worker version. Migrations are backward compatible after launch (§6), so a rollback does not need a schema change.

### Configuration and secrets

| Name                                                                                        | Used by       | Secret              |
| ------------------------------------------------------------------------------------------- | ------------- | ------------------- |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`                                                     | Web           | Yes / no            |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                                  | Web           | No / yes            |
| `RESEND_API_KEY`, `EMAIL_FROM`                                                              | Web           | Yes / no            |
| `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN`, `PADDLE_ENV`  | Web           | Yes / yes / no / no |
| `REVALIDATE_TOKEN`                                                                          | Web, pipeline | Yes                 |
| `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`                                    | Web           | Yes / no            |
| `PUBLIC_AUDIO_BASE_URL`, `SITE_URL`, `ALLOW_INDEXING`                                       | Web           | No                  |
| `ELEVENLABS_API_KEY`, `LLM_API_KEY`, `LLM_BASE_URL`                                         | Pipeline      | Yes                 |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Pipeline, CI  | Yes                 |

---

## 13. Implementation risks and open technical questions

The five Stage 0 questions were answered while building `add-platform-foundation`; the evidence is in [`spikes/stage-0-technical-spike.md`](spikes/stage-0-technical-spike.md).

| Risk or question                                                                                                                                            | Answer (2026-11-26/27)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript 7 with Next.js 16.4, drizzle-kit and Biome                                                                                                       | **Answered** — 7.0.2 works across `tsc`, `next build`, `drizzle-kit`, Vitest, Playwright and `tsx`; no 6.x fallback needed (spike report §2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| better-auth created per request on Workers; schema generation without a Workers environment                                                                 | **Answered** — per-request construction proven end to end; the schema is generated without a database via `pnpm dlx auth@1.7.28 generate` (spike report §1.3, §4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Streaming an R2 object through a Next.js route handler on OpenNext with correct `206` behaviour on iOS, screen locked                                       | **Answered (2026-11-26/27)** — the server contract is proven (`206` with `Content-Range` on seek, 401/403/302; e2e in Chromium), and the device checklists passed on iPhone Safari + Android Chrome — gate G0 met; one deploy-time fix: `media-src` needed `https://*.r2.dev` for the free-chapter redirect (spike report §1.6, §8.2, finding 18)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ISR generated on first request, reading D1, with on-demand revalidation through the D1 tag cache                                                            | **Answered (2026-11-26/27)** — proven end to end by `e2e/revalidate.spec.ts` and confirmed live on staging with the full cycle (cache HIT → D1 edit invisible → `revalidateTag` → visible → restore), task 5.6 ✓ (spike report §1.1, §8.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Compressed bundle size with Next.js + better-auth + Drizzle                                                                                                 | **Answered** — 1859 KiB (~1.8 MiB) compressed of the 7 MiB line (spike report §3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Timestamp tolerance for real Paddle sandbox deliveries                                                                                                      | **Mostly answered (2026-11-26/27)** — the default 5 s accepted every real sandbox delivery on staging; the forced-retry observation remains open, folded into `add-subscription-checkout` (spike report §6.3, §8.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Git host and CI (decision F)                                                                                                                                | **Settled (2026-11-26/27)** — GitHub private repo `siimliimand/fabalune`; CI green on push, the checks-gated staging deploy live, the failure drill passed (spike report §8.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ElevenLabs quality in German and the Nordic languages; dialogue vs line-by-line; character limit per request for v4 (their documentation gives two figures) | **Mostly answered (2026-11-27/30)** — dialogue vs line-by-line settled by `add-dialogue-voice-default` (dialogue is the default: one Text-to-Dialogue request per episode); the pigs comparison ran multilingual_v2-line vs eleven_v3-dialogue, so a formal v4-vs-v3 naturalness test never ran; the v4 character limit is handled operationally by the model-derived chunk budget; the German sample passed QA first try (WER 0.8%); Nordic languages untested (due at their stages)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Whether ElevenLabs rights to generated audio survive a plan downgrade                                                                                       | Still open — owner track, before the first downgrade                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D1 access from the laptop pipeline: HTTP driver vs an ingest API on the Worker                                                                              | **Answered (2026-11-27)** — a typed D1 REST client in `pipeline/io/d1-rest.ts` (parameterized statements + array batches, zod-validated results): the assumed "Drizzle HTTP driver" does not exist in drizzle-orm 0.45.4 (no `d1-http` export), an ingest API would be a new auth surface for one operator's writes, and pinning an old drizzle-orm for a removed driver is a downgrade to avoid ~60 lines (add-pipeline-cli design decision 1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Localized path segments without middleware                                                                                                                  | Still open — design of C06 (`add-story-pages`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Offline episodes in a PWA for paid audio (service-worker cache and entitlement expiry)                                                                      | Still open — design of C15 (`add-paid-streaming`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Custom domain on the public bucket and cache behaviour for large audio files                                                                                | Still open — C13 (`launch-free-mvp`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Stripe Managed Payments availability for an Estonian company                                                                                                | **Superseded (2026-11-26/27)** — decision B settled on Paddle; the question returns only if a Paddle agreement fails to materialize                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Email provider: keep Resend or move to Cloudflare Email Sending (all services inside Cloudflare)                                                            | **Decided (2026-11-29)** — keep Resend through the launch and the G1 gate: magic links are the deliverability-critical path, and Email Sending is still labelled beta (public beta 2026-04-16) with an unpublished, reputation-gated starting daily quota. After G1, a small change may move the magic links to the Email Sending Workers binding (`env.EMAIL.send()`): squarely transactional per Cloudflare's FAQ, 3,000 emails/month included on the already-paid Workers plan (vs Resend's 100/day free cap), and both senders already sit behind injectable-fetch seams, so the swap is one module per sender. Conditions: rewrite the SPF record at cutover (Resend's include and Cloudflare's cannot coexist; DKIM selectors can), and confirm Cloudflare's data-residency posture for mail first. The weekly digest stays on an ESP: Cloudflare Email Sending is transactional-only by its FAQ, and a recurring opt-in digest is bulk-shaped — its RFC 8058 one-click unsubscribe is itself a bulk-sender requirement |

---

## Appendix — Facts checked on 2026-11-26 for this plan

| Fact                                                                                                                                                                                                                                                                                  | Source                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Package versions in §3; `@opennextjs/cloudflare` peer range `next >=16.4.5`, `wrangler ^4.148`; `@cloudflare/vitest-pool-workers` peer `vitest ^4.1`                                                                                                                                  | npm registry                                                                  |
| OpenNext supports all Next.js 16 minors; `proxy.ts` support is experimental; small-site caching recipe (R2 incremental cache, DO queue, D1 tag cache); cache purge needs a zone; queue is needed only for time-based revalidation; deploy populates the cache through a helper Worker | opennext.js.org/cloudflare (overview, get-started, caching, cli)              |
| Drizzle on Workers: no global client; `getCloudflareContext({ async: true })` in static routes                                                                                                                                                                                        | opennext.js.org/cloudflare/howtos/db                                          |
| `revalidateTag(tag, profile)`; single-argument form deprecated; revalidation is triggered by the next request                                                                                                                                                                         | nextjs.org/docs (revalidateTag)                                               |
| D1 jurisdictions (`eu`) can be set only at creation; R2 jurisdictions likewise and need `jurisdiction` in the binding                                                                                                                                                                 | developers.cloudflare.com (D1 data location, R2 data location)                |
| better-auth: Drizzle adapter is `@better-auth/drizzle-adapter`; magic links expire after 300 s by default and are consumed on first use                                                                                                                                               | better-auth.com/docs                                                          |
| Paddle webhooks: `Paddle-Signature` (`ts`, `h1`), HMAC-SHA256 over `ts:rawBody`; `event_id` for de-duplication; delivery order not guaranteed (`occurred_at`); respond within 5 seconds; webhook simulator with subscription scenarios                                                | developer.paddle.com/webhooks                                                 |
| ElevenLabs Text to Dialogue: ≤ 10 voices, ≤ 2,000 characters recommended per request, `previous_request_ids`, pronunciation dictionaries, WAV/PCM 44.1 kHz on Pro tier, EU residency host                                                                                             | elevenlabs.io/docs/api-reference/text-to-dialogue                             |
| Plugin pipeline behaviour (script format, 3 attempts per line, pause handling)                                                                                                                                                                                                        | `unejutumaa/wp-content/plugins/ai-bedtime-stories/includes/class-abs-cpt.php` |

Not verified, to be confirmed in the change that depends on it: TypeScript 7 compatibility of the toolchain; custom domains on jurisdiction-restricted R2 buckets (avoided here by not restricting the public bucket); the effort estimates in §10.
