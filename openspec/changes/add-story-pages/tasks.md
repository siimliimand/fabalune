## 1. i18n and section configuration

- [x] 1.1 Add `next-intl` (exact 4.16.x per plan §3) with `createNextIntlPlugin` in `next.config.ts`; create `src/lib/i18n/` request config keyed by the validated lang with `setRequestLocale` support (no middleware); create `src/messages/en.json` with all UI strings: navigation, catalog filters, player labels, locked-panel offer copy, beta label, disclosure, language chooser, About and editorial-policy placeholder copy (site-plan derived until the owner supplies final text)
- [x] 1.2 Create `src/lib/sections.ts`: per-language section words (en: `stories`, `collections`), a resolver returning the validated section or null, and explicit exclusion of the literal page names (`about`, `editorial-policy`); unit tests for valid words, foreign words (e.g. `geschichten` under en) and reserved names

## 2. Query layer, cache wrappers and seed

- [x] 2.1 Add `listCatalogWithCollections` to `src/db/queries/content.ts`: published, unrestricted stories of a language with their per-language collection slugs and names aggregated (same rules as `listCatalog`); unit tests including a story in two collections and a story in none
- [x] 2.2 Generalize `src/lib/stories.ts` into the pages' cache module over the query layer: story page tagged `story:<id>` + `lang:<lang>`, catalog and home tagged `catalog:<lang>` + `lang:<lang>`, collection hub additionally tagged with each member's `story:<id>`, keeping the per-call `unstable_cache` creation pattern; unit tests for tag assembly
- [x] 2.3 Tonight's-story picker: published tales of the language ordered by title, index = days-since-epoch-UTC mod count; unit tests for same-date stability, next-date rotation and exclusion of draft/beta versions
- [x] 2.4 Extend `scripts/seed.ts` with one beta-status English story version (additive; existing load-bearing rows and R2 keys untouched) so the beta label/noindex path is e2e-verifiable

## 3. Presentation components

- [x] 3.1 Create `src/components/story/`: StoryCard, EpisodeListItem with free/paid marker, Player (native `<audio controls preload="none">` pointing at `/api/stream/<assetId>`, rendered only when a `ready` asset exists), LockedPanel (subscription offer copy, no price, no checkout), AboutBlock, DisclosureLabel with editor name, BetaLabel, Breadcrumbs
- [x] 3.2 Create the catalog filter client component over a shared filter-definitions module (type, collection, age window with overlap matching, length buckets using the query layer's constants); unit tests pinning age-overlap and length-bucket behaviour on the client side

## 4. Pages and routes

- [x] 4.1 Rewrite `src/app/page.tsx` as the static language chooser listing exactly the enabled languages, each named in its own language and linked to its home page
- [x] 4.2 Update `[lang]/layout.tsx`: keep `isLang` validation, wire `setRequestLocale`; `<html lang>` stays owned by the root layout
- [x] 4.3 Home page `[lang]/page.tsx`: tonight's story plus catalog highlights from the cached home wrapper; per-language `generateMetadata` (title/description)
- [x] 4.4 Catalog page `[lang]/[section]/page.tsx` for the stories section: full server-rendered list in the initial HTML, enhanced by the filter client component; 404 for other section words
- [x] 4.5 Story page `[lang]/[section]/[slug]/page.tsx`: branch on section and story type — tale page (text, about block, disclosure, age guidance, player), book overview (episode list with free/paid markers and links) or collection hub (published stories of the collection); breadcrumbs; `notFound()` for unknown section/slug combinations
- [x] 4.6 Episode page `[lang]/[section]/[slug]/[episode]/page.tsx`: digits-only episode parameter, text plus player or LockedPanel, previous/next episode and book-overview links; 404 for non-numeric or out-of-range numbers
- [x] 4.7 Literal `[lang]/about` and `[lang]/editorial-policy` pages from message-file copy, linked from story-page disclosures and the footer
- [x] 4.8 Delete the spike's `[lang]/stories/[slug]` page and confirm no route conflicts (static segments take precedence; the section validator rejects their names)

## 5. Local verification

- [x] 5.1 Unit suites green: section resolver, nightly pick, cache-tag assembly, client filter logic, `listCatalogWithCollections`
- [x] 5.2 `pnpm check` green (typecheck, lint, unit, edge-runtime check, bundle-size budget with `next-intl` included)
- [x] 5.3 E2E suite updated and green against `pnpm preview`: chooser, home, catalog + filters, tale page (text/about/label, free audio plays), book overview markers, episode navigation, collection hub, beta version shows label + noindex, and the 404 paths (disabled language, wrong section word, non-numeric/out-of-range episode, draft slug); the revalidation cycle spec still purges story and catalog tags

## 6. Deploy and verify

- [ ] 6.1 Push and let CI deploy staging; re-seed staging; verify pages, the on-demand revalidation cycle and free + paid playback on staging
- [ ] 6.2 Run the device checklist on iPhone Safari and Android Chrome (playback pages changed): tale playback, book overview, episode page, locked panel, seeking; record results in `docs/spikes/`
- [ ] 6.3 Run the manual production deploy workflow; verify health, noindex posture and isolation unchanged (no subscription rows), and that production pages respond sanely with an empty catalog (chooser, home, 404s)
- [ ] 6.4 `openspec validate --strict` passes and all tasks are checked off
