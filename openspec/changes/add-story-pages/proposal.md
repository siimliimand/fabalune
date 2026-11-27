## Why

The platform and the full content model exist (Stage 0 spike plus `add-content-model`), but the only public pages are spike placeholders: a bare story page and a dev surface. Every remaining Stage 1 change builds on the public pages — the player renders into them, SEO tags and sitemaps describe them, listen tracking measures them, accounts extend them — so the pages must land first, and they must already follow the routing, caching and editorial rules the baseline specs fix.

## What Changes

- Public ISR pages per enabled language: home (tonight's story plus catalog highlights), catalog with filters, tale page, book overview with the episode list and free/paid markers, episode page (text plus player or the locked presentation), collection hubs, and the About and editorial-policy pages. The root address becomes a static language chooser.
- Localized section route segment (decision E): `/[lang]/[section]/…` where `section` is validated against the configured word per language (English `stories`, `collections`), replacing the spike's `/[lang]/stories/[slug]` route.
- UI strings via `next-intl` without middleware, one message file per language; story content still comes only from D1. English is the only enabled language today.
- Pages consume the `add-content-model` query layer through tagged cache wrappers (`story:<id>`, `lang:<lang>`, `catalog:<lang>`) so on-demand revalidation keeps working unchanged.
- Free/paid presentation per the access model: tales play for anyone, book episodes show free/paid markers, locked episodes show their text with a locked player and a subscription offer (the checkout itself stays Stage 2).
- A minimal audio element (`preload="none"`, served through `/api/stream/<assetId>`) so free audio plays; the full player of site plan §6.4 remains `add-audio-player`'s scope.
- Beta language versions keep the noindex directive and visible beta label; drafts stay unreachable.

## Capabilities

### New Capabilities

None — the pages implement behaviour the existing capabilities already govern or extend them with the additions below.

### Modified Capabilities

- `content-catalog`: ADDS Catalog browsing (the per-language catalog listing with type, collection, age and length filters, age matching by overlap), Story addresses (tale address, book overview address, per-episode address) and Home page (per-language home with the nightly "tonight's story" highlight).
- `localization`: ADDS Localized section segment (the per-language section word in the path, validated, otherwise 404) and Language chooser (the root address lists exactly the enabled languages).

## Impact

- Code: `src/app/[lang]/**` restructured around the validated `[section]` segment, `src/app/page.tsx` becomes the language chooser, new cache-wrapper module over `src/db/queries/content.ts` (the spike wrapper `src/lib/stories.ts` evolves into it), story/UI components under `src/components/`, `src/messages/*.json`, i18n setup under `src/lib/i18n/`.
- Dependencies: `next-intl` (4.16.x, used without middleware per implementation plan §7.1).
- No database or migration changes, no API changes; pages call the existing `/api/stream/<assetId>` and `/api/admin/revalidate` endpoints unchanged.
- Deploys to staging with the full-model seed and is verified there; playback is touched, so the manual device checklist runs before archive.
