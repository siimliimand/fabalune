/**
 * next-intl request configuration (task 1.1, design decision 5).
 *
 * No middleware exists in this stack (OpenNext constraint, plan §7.1), so the
 * locale never arrives through next-intl's header mechanism. Instead the
 * `[lang]` layout and every page under it call `setRequestLocale(lang)` after
 * validating the segment; that value is surfaced here as `requestLocale`.
 * Outside `[lang]` (the root chooser) `requestLocale` is undefined, and any
 * translation call passes its locale explicitly — `getTranslations({ locale })`.
 *
 * `requestLocale` is deprecated in next-intl 4.16 in favour of Next's
 * `next/root-params`; it remains fully supported in 4.16.x and is the
 * mechanism the task pins (`setRequestLocale support`). Migration is mechanical
 * if the root-params API settles.
 *
 * The requested segment can be invalid here: `[lang]` is effectively a
 * catch-all (`/unknown.txt`), so an invalid value falls back to the default
 * language per next-intl's documented handling — the layout's `notFound()`
 * still refuses to render those requests; nothing visible depends on this
 * fallback carrying English.
 */

import { getRequestConfig } from "next-intl/server";
import { DEFAULT_LANG, isLang } from "../languages";

export default getRequestConfig(async ({ requestLocale }) => {
	const requested = await requestLocale;
	const lang = requested !== undefined && isLang(requested) ? requested : DEFAULT_LANG;
	return {
		locale: lang,
		messages: (await import(`../../messages/${lang}.json`)).default,
	};
});
