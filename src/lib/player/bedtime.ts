/**
 * Bedtime mode's shared bits (add-audio-player task 2.4, design decision
 * 7). The preference is device-local (`fab:bedtime` in localStorage — the
 * ADDED "Bedtime preference remembered" requirement); it never identifies
 * the visitor to the server.
 *
 * The presentation is `[data-bedtime="on"]` on `<html>`, applied BEFORE
 * first paint by a three-line inline bootstrap in `[lang]/layout.tsx` (this
 * module exports its exact source). Inline scripts are allowed by the
 * nonce-free CSP of public pages; the nonce CSPs planned for `/account` and
 * `/admin` never apply inside the `[lang]` tree.
 */

/** The localStorage key of the bedtime preference. */
export const BEDTIME_STORAGE_KEY = "fab:bedtime";

export const BEDTIME_ATTRIBUTE = "data-bedtime";

export const BEDTIME_ON = "on";

/** The stored value of an explicit daylight choice. */
export const BEDTIME_OFF = "off";

/**
 * The Evening Default (refine-bedtime-ritual design decision 3): a listener
 * who never chose on this device gets bedtime mode from 19:00 until 06:00 on
 * the device's LOCAL clock. The hour is read in the browser only — it never
 * reaches the server, and the server render stays identical for everyone.
 */
export const EVENING_START_HOUR = 19;
export const MORNING_END_HOUR = 6;

/**
 * Whether a page should open in bedtime mode: an explicit stored choice
 * ("on"/"off") always wins; anything else (never chose, junk) opens in
 * bedtime mode when the device prefers a dark appearance OR the local clock
 * is in the evening window (add-language-switcher decision 7). The
 * bootstrap below inlines exactly this logic.
 */
export function resolveBedtime(
	stored: string | null,
	localHour: number,
	prefersDark = false,
): boolean {
	if (stored === BEDTIME_ON) {
		return true;
	}
	if (stored === BEDTIME_OFF) {
		return false;
	}
	return prefersDark || localHour >= EVENING_START_HOUR || localHour < MORNING_END_HOUR;
}

/**
 * The pre-paint bootstrap: resolves the stored preference against the local
 * hour ({@link resolveBedtime}) and sets the theme attribute on <html>
 * synchronously, so neither a returning bedtime listener nor an evening
 * first-time visitor sees a light flash. Failure-tolerant (private mode,
 * disabled storage — storage failure falls back to the appearance + clock;
 * an unsupported matchMedia counts as a light device).
 */
export const BEDTIME_BOOTSTRAP_SCRIPT = `(function(){var s=null;try{s=localStorage.getItem(${JSON.stringify(
	BEDTIME_STORAGE_KEY,
)})}catch(e){}var d=false;try{d=matchMedia("(prefers-color-scheme: dark)").matches}catch(e){}try{var h=new Date().getHours();if(s===${JSON.stringify(BEDTIME_ON)}||(s!==${JSON.stringify(
	BEDTIME_OFF,
)}&&(d||h>=${EVENING_START_HOUR}||h<${MORNING_END_HOUR})))document.documentElement.setAttribute(${JSON.stringify(
	BEDTIME_ATTRIBUTE,
)},${JSON.stringify(BEDTIME_ON)})}catch(e){}})()`;

/** Whether bedtime mode is currently applied to the document. */
export function isBedtimeOn(document_: Document = document): boolean {
	return document_.documentElement.getAttribute(BEDTIME_ATTRIBUTE) === BEDTIME_ON;
}

/** Apply or clear bedtime mode on the document. */
export function setBedtime(on: boolean, document_: Document = document): void {
	if (on) {
		document_.documentElement.setAttribute(BEDTIME_ATTRIBUTE, BEDTIME_ON);
	} else {
		document_.documentElement.removeAttribute(BEDTIME_ATTRIBUTE);
	}
}

/** Persist the preference (best effort — storage may be unavailable). */
export function storeBedtime(on: boolean): void {
	try {
		localStorage.setItem(BEDTIME_STORAGE_KEY, on ? BEDTIME_ON : BEDTIME_OFF);
	} catch {
		// private mode / storage disabled: the toggle still works for this view
	}
}
