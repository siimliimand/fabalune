## 1. Pure foundations

- [x] 1.1 `src/lib/seo/podcast-feed.ts`: item entry types (title, slug, summary, pubDate, duration seconds, bytes, r2Key) and channel config (title, description, link, art URL, owner name/email, language, category), `podcastFeedXml()` — RSS 2.0 with the iTunes namespace, RFC-822 dates, escaped text, newest-first ordering; unit tests pin the XML shape, escaping, the empty feed, item mapping and the disclosure line in the description
- [x] 1.2 Query `listFeedItems(db, lang)` in `src/db/queries/content.ts`: published tales only (`type = 'tale'`, both statuses published, `visibleInMarket`), latest ready `audio_assets` version joined per tale; workers tests in `tests/workers/content-queries.test.ts` pin book/beta/draft/restricted exclusion and the version pick

## 2. Route, copy, art

- [x] 2.1 `src/app/[lang]/podcast.xml/route.ts`: `isLang` gate → 404, `force-dynamic`, `application/rss+xml`, origin via `getSiteUrl()`, item page links composed through `sectionPath`, enclosure URL composed from `PUBLIC_AUDIO_BASE_URL` only after r2-key validation, strings via explicit-locale `getTranslations`
- [x] 2.2 `feed` namespace in `src/messages/en.json`: channel title, show description carrying the AI-narration disclosure, episode description template (summary + site link)
- [x] 2.3 `scripts/generate-podcast-art.ts` (Playwright screenshot of a 1400×1400 template, og-default pattern) → committed `public/podcast-art.png` ≤ 512 kB; channel `<itunes:image>`, `<itunes:owner>`, category Kids & Family, `explicit false`, `episodic` type from the channel config

## 3. Local verification

- [x] 3.1 `e2e/seo.spec.ts` feed section: valid RSS root with both namespaces, one item per seeded tale (enclosure address, page link, duration), no books or beta/draft fixtures, disclosure string present in the served XML, `/de/podcast.xml` → 404, content-type header asserted
- [x] 3.2 `pnpm check` green; full unit + workers suites and the full e2e run pass; bundle budget unchanged

## 4. Staging, production, close-out

- [ ] 4.1 CI staging deploy green; sweep `https://staging.fabaluna.com/en/podcast.xml`: valid XML, seeded tales listed with enclosures, disclosure visible, no beta/draft rows, `/de/podcast.xml` 404, page and playback behaviour unchanged
- [ ] 4.2 Manual production deploy: feed route live with a valid empty channel; health, noindex posture and isolation (0 content rows) re-verified; no production content published
- [ ] 4.3 Runbook: feed section — per-language address, directory-submission checklist (Apple/Spotify requirements, AI disclosure in the show copy, the owner-updatable channel email, art regeneration command)
- [ ] 4.4 Close out: `openspec validate --strict` passes, all tasks checked, AGENTS.md current state updated (seo-discovery complete at 11 requirements)
