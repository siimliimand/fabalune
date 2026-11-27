/**
 * Cover-artwork URL builder (add-audio-player task 1.3, design decision 6).
 *
 * Covers do not exist yet — no schema columns, no producer (site plan §7.10
 * puts them in the pipeline). Until then the player derives the artwork URL
 * server-side from a DOCUMENTED CONVENTION over the public audio base:
 *
 *   <PUBLIC_AUDIO_BASE_URL>/covers/<lang>/<slug>-512.webp
 *
 * The pipeline's cover step must write that key layout (the `r2-key` schema
 * covers audio keys only today). A missing file is ignored by the browser —
 * the lock screen simply shows title and controls — and an unconfigured
 * base yields null, so the pages never emit a junk URL. C08 (Open Graph
 * images) is expected to adopt the same convention.
 */

/** Lowercase language-code segment (same shape as the r2-key schema's). */
const LANG_SEGMENT = /^[a-z]{2,8}$/;

/** Lowercase slug segment: ASCII alphanumerics, hyphen-separated. */
const SLUG_SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The per-story cover object under the public bucket's covers/ prefix. */
export function coverPath(lang: string, slug: string): string {
	return `covers/${lang}/${slug}-512.webp`;
}

/**
 * The absolute artwork URL for a story, or null when the public audio base
 * is unconfigured or the (lang, slug) segments are not the documented
 * shapes. Validating here keeps a corrupt slug from ever reaching the lock
 * screen as an artwork URL.
 */
export function coverUrl(
	publicAudioBaseUrl: string | null | undefined,
	lang: string,
	slug: string,
): string | null {
	const base = publicAudioBaseUrl?.trim().replace(/\/+$/, "");
	if (!base) {
		return null;
	}
	if (!LANG_SEGMENT.test(lang) || !SLUG_SEGMENT.test(slug)) {
		return null;
	}
	return `${base}/${coverPath(lang, slug)}`;
}
