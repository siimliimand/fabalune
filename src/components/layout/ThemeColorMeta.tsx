import { THEME_COLOR_DAYLIGHT, THEME_COLOR_META_ID } from "@/lib/player/bedtime";

/**
 * The browser-interface colour (`<meta name="theme-color">`), daylight value.
 * Bedtime mode switches it to the bedtime background: the pre-paint bootstrap
 * (src/lib/player/bedtime.ts) sets it in the same step as `data-bedtime`, and
 * `setBedtime` keeps it in step afterwards. It is a plain tag rather than the
 * `viewport.themeColor` export because that export is static and cannot
 * follow a device-local preference.
 */
export function ThemeColorMeta() {
	return <meta id={THEME_COLOR_META_ID} name="theme-color" content={THEME_COLOR_DAYLIGHT} />;
}
