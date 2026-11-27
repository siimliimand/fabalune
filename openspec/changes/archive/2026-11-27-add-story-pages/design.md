## Context

Stage 0 is archived and `add-content-model` has landed the full content schema, the typed query layer (`src/db/queries/content.ts`) and the full-model seed. The public surface is still the spike: a bare `/[lang]/stories/[slug]` page, a placeholder root page and the `/dev` surface. Six Stage 1 changes (player, SEO base, podcast feed, listen tracking, free accounts, weekly email) all attach to the public pages, so the page tree, its routing rules and its cache tags must exist first.

Fixed by earlier decisions and the baseline specs:

- Routing without middleware/proxy (OpenNext constraint, plan §7.1); language validated in the `[lang]` layout; decision E localizes the section path segment.
- ISR generated on first request, `generateStaticParams` returns `[]`, `dynamicParams` stays true (plan §7.2); on-demand revalidation through tags `story:<id>`, `lang:<lang>`, `catalog:<lang>`, `feed:<lang>` with `revalidateTag(tag, "max")`.
- `cacheComponents` stays off, so `'use cache'`/`cacheTag` are unavailable; `unstable_cache` remains supported in Next 16 and is what the spike validated. Its entries persist across deployments, which `use cache` entries do not — a second reason to stay.
- Story text and metadata come from D1 (`story_i18n.seo_title`/`seo_desc` exist since migration 0002); UI strings come from message files.
- English is the only enabled language; German words arrive with Stage 3.

## Goals / Non-Goals

**Goals:**

- The full per-language page tree: home, catalog, tale page, book overview, episode page, collection hubs, About, editorial policy; static language chooser at `/`.
- Localized, validated `[section]` segment per decision E; wrong section words 404.
- `next-intl` UI strings without middleware; every visible chrome string translatable from day one.
- Cache wrappers over the query layer tagged for the existing revalidation endpoint; the home page's "tonight's story" rolls over by date via time-based revalidation.
- Free/paid presentation per the access model, including the locked-episode page with subscription offer (no checkout yet).
- Beta versions keep noindex and the visible beta label; drafts stay unreachable.

**Non-Goals:**

- No canonical/hreflang/JSON-LD/sitemaps/Open Graph — that is `add-seo-base` (C08). Pages carry only per-story `generateMetadata` title/description/robots so C08 has a clean surface.
- No Media Session/sleep timer/autoplay player — `add-audio-player` (C07) replaces the minimal audio element this change ships.
- No checkout, plans or prices — Stage 2; the locked page's offer is an informational panel without a price (prices never come from the client, and the `plans` table does not exist yet).
- No new enabled languages and no localized UI beyond English strings (structure ready for German at Stage 3).
- No listen events, favorites or progress on pages (C10/C11); the home page therefore has no "continue listening" row yet.

## Decisions

### 1. One validated `[section]` segment instead of literal route trees

`[lang]/[section]/…` where `section` is checked against the language's configured section words (`en`: `stories`, `collections`). A dedicated module (`src/lib/sections.ts`) maps language → section words; unknown values call `notFound()`. Literal static folders (`[lang]/about`, `[lang]/editorial-policy`) sit beside the dynamic segment — Next.js resolves static segments first, and the validator rejects their names inside `[section]`, so no ambiguity remains.

_Alternative:_ literal `stories/` and `collections/` folders per language. Rejected: localized section words (decision E) would need one tree per language or a middleware rewrite, and middleware is banned on this stack; the validated parameter needs neither.

### 2. Route-to-page mapping

| Route                                       | File                                         | Content                                                          |
| ------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------- |
| `/`                                         | `src/app/page.tsx`                           | Language chooser (static; links to each enabled language's home) |
| `/[lang]`                                   | `[lang]/page.tsx`                            | Home: tonight's story + catalog highlights                       |
| `/[lang]/[section]` (stories)               | `[lang]/[section]/page.tsx`                  | Catalog with filters                                             |
| `/[lang]/[section]/[slug]` (stories)        | `[lang]/[section]/[slug]/page.tsx`           | Tale page, or book overview when `story.type = "book"`           |
| `/[lang]/[section]/[slug]/[episode]`        | `[lang]/[section]/[slug]/[episode]/page.tsx` | Episode page; `episode` must match `\d+`, else 404               |
| `/[lang]/[section]/[slug]` (collections)    | same `[slug]` page, branch on section        | Collection hub                                                   |
| `/[lang]/about`, `/[lang]/editorial-policy` | literal folders                              | Static editorial pages, copy from message files                  |

One `[slug]` page file branches on the resolved section and story type — the three shapes share the data load (`getStoryDetail`) and differ only in presentation components.

### 3. Cache wrappers: the spike's per-call `unstable_cache` generalized

`src/lib/stories.ts` (the spike's single wrapper) grows into the pages' cache module over `src/db/queries/content.ts`: story page (`story:<id>`, `lang:<lang>`), catalog and home (`catalog:<lang>`, `lang:<lang>`), collection hub (`catalog:<lang>`, `lang:<lang>`, plus each member's `story:<id>`). The per-call creation pattern stays, because `unstable_cache` fixes tags at creation and the story id is only known after the uncached id lookup. The home wrapper passes `revalidate: secondsUntilNextUtcMidnight()` so tonight's story rolls over within the night without touching the on-demand tags.

The catalog payload needs each story's collections (the client-side filter), which the query layer does not expose yet — one aggregate query (`listCatalogWithCollections`) is added to `src/db/queries/content.ts`, keeping the query layer the single read surface.

_Alternative:_ `searchParams`-driven server filtering per filter combination. Rejected: `searchParams` make the route dynamic and defeat ISR; the whole point is cached public pages.

### 4. Catalog filters run client-side over a server-rendered list

The catalog page server-renders the full published list of the language (tens of rows at launch) in the initial HTML — `seo-discovery` forbids content that depends on scripts. A small client component then filters that payload (type, collection, age window, length bucket) without a network call. The query layer's server-side filters remain for admin/pipeline and tests. Length-bucket thresholds come from the query layer's constants.

### 5. `next-intl` without middleware, server-side only

`next-intl` (4.16.x, plan §3) with `getRequestConfig` keyed by the validated `[lang]`, `setRequestLocale` for static rendering, one message file per language under `src/messages/`. All page components stay server components and read strings with `getTranslations`; no client provider except the catalog filter component, which receives its strings as props. The Next.js config gains the official `createNextIntlPlugin` wrapper.

_Alternative:_ plain per-language dictionary modules (the bundled internationalization guide's minimal pattern). Rejected for now: the plan pins `next-intl`, and plural/ICU handling arrives with German; if it fights ISR/OpenNext in verification, the dictionary loader is the documented fallback and swapping it later is mechanical.

### 6. Story page composition (editorial rules rendered, minimal player)

Server-rendered per page: title, summary, full text (markdown split as today — no markdown dependency yet), "about this tale" block, the disclosure label with the editor's name (the reviewer identity recorded at sign-off — the `reviewed_by` column of migration 0002; the original draft said `edited_by`, the shipped column name is `reviewed_by`), age guidance, breadcrumbs to catalog and collection, and for books the episode list with free/paid markers plus next/previous episode links. The player is a native `<audio controls preload="none" src="/api/stream/<assetId>">` rendered only when a `ready` audio asset exists; `preload="none"` honours the player spec's "text first" rule until C07 replaces it. Locked episodes render the same text with a locked player panel and the subscription offer copy — no price, no checkout, marked for C14/C15 to wire.

### 7. Beta and metadata handling in this change

`generateMetadata` sets title/description from `seo_title`/`seo_desc` (falling back to `title`/`summary`) and `robots: { index: false }` for beta versions plus the visible beta label; published versions emit no per-page robots directive (the global build-time gate stays in charge until launch). Canonical, alternates and structured data are deliberately absent (Non-Goals).

_Amendment during implementation (2026-11-27):_ the baseline specs make beta versions **visitable** — the localization spec's "Beta versions" requires label + noindex on a shown page, and "Publication state per language" forbids only drafts — while the catalog ("Only published … MUST appear"), the home page and the collection hubs (the Collections requirement: "published version in that language") stay published-only. The query layer therefore gains an explicit `includeBeta` detail-page mode (SQL `status IN ('published','beta')` plus the unchanged market-restriction check): story/episode pages serve published + beta, every listing keeps the published-only default, and the status boundary stays in SQL rather than moving into page code. `_Alternative:_ pages filter drafts out of the include-unpublished escape hatch — rejected: that moves the publication boundary from SQL to JavaScript, against the add-content-model design decision 5._`

### 8. Tonight's story is a deterministic daily pick

Home page: published tales of the language, ordered by title, index = `daysSinceEpochUtc mod count`. Same day → same tale in every region; the pick needs no curation data and cannot leak drafts. Featured rows are simply the catalog list minus tonight's story until a curation mechanism exists (Stage 4 admin).

### 9. Testing follows the repo's three levels

Unit: section-word validation, episode-number parsing, tonight's-story pick, cache-tag assembly. E2E (Playwright against `pnpm preview`, seeded database): home renders tonight's story, catalog lists seed stories and filters, tale page shows text/about/label and plays free audio, book overview shows markers, episode navigation, collection hub, language chooser, and the 404 paths (bad lang, bad section word, bad episode number, draft slug). Existing e2e specs that hit the old `/[lang]/stories/…` path are updated in the same change.

## Risks / Trade-offs

- [`next-intl` + OpenNext ISR interaction surprises us] → verify setRequestLocale rendering on `pnpm preview` early in implementation; the plain-dictionary fallback (decision 5) is mechanical to swap to.
- [Route restructure breaks existing e2e/device fixtures] → all specs updated in this change; staging re-seeded and the device checklist re-run because playback pages change.
- [Client-side filtering drifts from the SQL filters' semantics] → one shared filter-definition module types both; unit tests pin the age-overlap and length-bucket behaviour on the client side against the same constants.
- [`[section]` swallows a future top-level page] → the validator whitelists section words explicitly, so adding a literal folder only requires excluding its name from the map; noted in `src/lib/sections.ts`.
- [Home page cache pinned to UTC midnight rolls at the wrong moment for families] → acceptable: the highlight is a rotation, not a schedule; if it matters later, a per-language offset joins the section config.

## Migration Plan

1. Implement the route tree, cache wrappers, i18n setup and components locally against the seeded local database; `pnpm check` green.
2. Run the Playwright suite against `pnpm preview` (ISR behaviour, 404 paths, playback of seed audio).
3. Push: CI applies nothing new (no migration), deploys to staging; staging re-seeded, verify pages + revalidation + free/paid playback on staging.
4. Device checklist on iPhone Safari and Android Chrome (playback touched), then the manual production deploy; verify health and that staging's noindex posture is unchanged.
5. Rollback: redeploy the previous Worker version — no schema or API changes to unwind.

## Open Questions

None blocking. The exact About/editorial-policy copy is the owner's; the pages ship with the site-plan-derived placeholder text in `src/messages/en.json` until the owner supplies final copy.
