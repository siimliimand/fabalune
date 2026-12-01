import { ENABLED_LANGUAGES } from "./languages";

/** The chooser's language-suggestion, as pure logic (the script inlines it). */

/**
 * The first enabled language among the device's preferred languages
 * (`navigator.languages`), by primary subtag ("de-AT" → "de"); null when none
 * matches. The inline script below inlines exactly this logic.
 */
export function pickSuggestedLanguage(
	preferred: readonly string[],
	enabled: readonly string[] = ENABLED_LANGUAGES,
): string | null {
	for (const tag of preferred) {
		const primary = String(tag).toLowerCase().split("-")[0] ?? "";
		if (enabled.includes(primary)) {
			return primary;
		}
	}
	return null;
}

/**
 * The reveal script (add-language-switcher decision 6): a constant string —
 * no user input reaches it — that unhides the one `[data-suggest]` line
 * matching the device's language. It never navigates, stores or sends
 * anything; failure leaves the plain chooser. Allowed by the nonce-free CSP
 * of public pages, like the bedtime bootstrap.
 */
export const LANGUAGE_SUGGEST_SCRIPT = `(function(){try{var l=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language];var e=${JSON.stringify(
	[...ENABLED_LANGUAGES],
)};for(var i=0;i<l.length;i++){var c=String(l[i]).toLowerCase().split("-")[0];if(e.indexOf(c)>-1){var n=document.querySelector('[data-suggest="'+c+'"]');if(n)n.hidden=false;return}}}catch(x){}})()`;
