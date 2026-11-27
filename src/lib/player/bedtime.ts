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

/**
 * The pre-paint bootstrap: reads the stored preference and sets the theme
 * attribute on <html> synchronously, so a returning bedtime listener never
 * sees a light flash. Failure-tolerant (private mode, disabled storage).
 */
export const BEDTIME_BOOTSTRAP_SCRIPT = `(function(){try{if(localStorage.getItem(${JSON.stringify(
	BEDTIME_STORAGE_KEY,
)})===${JSON.stringify(BEDTIME_ON)})document.documentElement.setAttribute(${JSON.stringify(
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
		localStorage.setItem(BEDTIME_STORAGE_KEY, on ? BEDTIME_ON : "off");
	} catch {
		// private mode / storage disabled: the toggle still works for this view
	}
}
