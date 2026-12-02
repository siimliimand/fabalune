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
 * The browser-interface colour (`<meta name="theme-color" id=…>`): daylight
 * white, or the bedtime background while bedtime is on, so a phone's address
 * bar never stays white in a dark room. The tag itself is rendered by
 * ThemeColorMeta (the global 404 document has none: the bootstrap creates it
 * there); this module only switches or creates its `content`.
 */
export const THEME_COLOR_META_ID = "fab-theme-color";
export const THEME_COLOR_DAYLIGHT = "#ffffff";
export const THEME_COLOR_BEDTIME = "#14110d";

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
export const BEDTIME_BOOTSTRAP_SCRIPT = [
	"(function(){",
	"var s=null;",
	`try{s=localStorage.getItem(${JSON.stringify(BEDTIME_STORAGE_KEY)})}catch(e){}`,
	"var d=false;",
	'try{d=matchMedia("(prefers-color-scheme: dark)").matches}catch(e){}',
	"try{",
	"var h=new Date().getHours();",
	`if(s===${JSON.stringify(BEDTIME_ON)}||(s!==${JSON.stringify(BEDTIME_OFF)}&&(d||h>=${EVENING_START_HOUR}||h<${MORNING_END_HOUR}))){`,
	`document.documentElement.setAttribute(${JSON.stringify(BEDTIME_ATTRIBUTE)},${JSON.stringify(BEDTIME_ON)});`,
	`var m=document.getElementById(${JSON.stringify(THEME_COLOR_META_ID)});`,
	// Pages without the daylight tag (the global 404 document) get one made.
	`if(!m){m=document.createElement("meta");m.id=${JSON.stringify(THEME_COLOR_META_ID)};m.name="theme-color";document.head.appendChild(m)}`,
	`m.setAttribute("content",${JSON.stringify(THEME_COLOR_BEDTIME)})`,
	"}",
	"}catch(e){}",
	"})()",
].join("");

/** Whether bedtime mode is currently applied to the document. */
export function isBedtimeOn(document_: Document = document): boolean {
	return document_.documentElement.getAttribute(BEDTIME_ATTRIBUTE) === BEDTIME_ON;
}

/** Apply or clear bedtime mode on the document (and the browser-interface colour with it). */
export function setBedtime(on: boolean, document_: Document = document): void {
	if (on) {
		document_.documentElement.setAttribute(BEDTIME_ATTRIBUTE, BEDTIME_ON);
	} else {
		document_.documentElement.removeAttribute(BEDTIME_ATTRIBUTE);
	}
	let meta = document_.getElementById(THEME_COLOR_META_ID);
	if (!meta && on) {
		meta = document_.createElement("meta");
		meta.id = THEME_COLOR_META_ID;
		meta.setAttribute("name", "theme-color");
		document_.head.appendChild(meta);
	}
	meta?.setAttribute("content", on ? THEME_COLOR_BEDTIME : THEME_COLOR_DAYLIGHT);
}

/** Persist the preference (best effort — storage may be unavailable). */
export function storeBedtime(on: boolean): void {
	try {
		localStorage.setItem(BEDTIME_STORAGE_KEY, on ? BEDTIME_ON : BEDTIME_OFF);
	} catch {
		// private mode / storage disabled: the toggle still works for this view
	}
}

/**
 * Apply the remembered choice / the Evening Default on the client, for pages
 * the server could not give the pre-paint bootstrap: a `notFound()` raised
 * while a response is streaming is delivered as an error shell that React
 * renders in the browser, and inline scripts inserted that way never run.
 * Same decision as the bootstrap ({@link resolveBedtime}); a no-op when
 * bedtime is already applied.
 */
export function applyBedtimeFromDevice(document_: Document = document): void {
	if (isBedtimeOn(document_)) {
		return;
	}
	let stored: string | null = null;
	try {
		stored = localStorage.getItem(BEDTIME_STORAGE_KEY);
	} catch {
		// storage disabled: fall back to appearance + clock
	}
	let prefersDark = false;
	try {
		prefersDark = matchMedia("(prefers-color-scheme: dark)").matches;
	} catch {
		// unsupported matchMedia counts as a light device
	}
	if (resolveBedtime(stored, new Date().getHours(), prefersDark)) {
		setBedtime(true, document_);
	}
}
