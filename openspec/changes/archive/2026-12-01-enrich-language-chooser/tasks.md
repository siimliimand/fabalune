## 1. Shared footer

- [x] 1.1 Extract the `[lang]` footer into `src/components/layout/SiteFooter.tsx({ lang })`, with locale-pinned `nav` translations and identical markup. Keep `AnalyticsBeacon` in the `[lang]` layout.
- [x] 1.2 Switch `src/app/[lang]/layout.tsx` to `<SiteFooter lang={lang} />` and confirm the language-tree footer renders unchanged.

## 2. Copy

- [x] 2.1 Add `chooser.rowLead` and `chooser.points.{classics,reviewed,voices}` to `src/messages/en.json`. Add `chooser.rowLead` to `de.json`, flagged for Sandmann's review in the status log.
- [x] 2.2 Add a unit test that every language in `ENABLED_LANGUAGES` ships `chooser.rowLead`.

## 3. Chooser page

- [x] 3.1 Render each row as two lines: the name, plus `rowLead` from that language's catalog in a `lang`-marked span. Keep the rows at least 56px, keep `hrefLang`/`lang` on the link, and keep the hover and bedtime styles.
- [x] 3.2 Render the three "what this is" points between the tagline and the language list.
- [x] 3.3 Render `<SiteFooter lang={DEFAULT_LANG} />` below `main`, inside `.bedtime-scope`.
- [x] 3.4 Widen `websiteNode` `inLanguage` to `string | string[]`, and emit website + organization JSON-LD on `/`.
- [x] 3.5 Confirm the page still prerenders statically: the build output marks `/` static, and no request-scoped API is used.

## 4. Verification

- [x] 4.1 e2e: `/` lists the enabled languages, each with its own-language lead and `lang` attribute; the points include the AI-voices disclosure; the footer's legal links resolve (200); and JSON-LD parses with WebSite + Organization.
- [x] 4.2 e2e: `/` makes no analytics request and does not redirect under `Accept-Language: de`; the first language row is in view at 375×667; the bedtime mode styles the new surfaces.
- [x] 4.3 Run `pnpm lint`, the type check, unit tests and e2e green. Deploy to staging and check `staging.fabaluna.com/` in light and bedtime mode on a phone.

## 5. Docs

- [x] 5.1 Update the DESIGN.md "The Language Chooser" section (row lead, points, footer), and regenerate the `.impeccable/design.json` chooser entry.
- [x] 5.2 Append a status entry to `docs/status-log.md`.
