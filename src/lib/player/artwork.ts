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

/**
 * The published cover sizes (add-story-covers design decision 2). One square
 * master is encoded into these files under the public bucket's covers/
 * prefix; `og` is the 1200×630 large-card frame with the whole square
 * inside it (decision 9).
 */
export const COVER_SIZES = {
	"512": { suffix: "512.webp", width: 512, height: 512, contentType: "image/webp" },
	"768": { suffix: "768.webp", width: 768, height: 768, contentType: "image/webp" },
	"1200": { suffix: "1200.webp", width: 1200, height: 1200, contentType: "image/webp" },
	"1400": { suffix: "1400.jpg", width: 1400, height: 1400, contentType: "image/jpeg" },
	og: { suffix: "og.jpg", width: 1200, height: 630, contentType: "image/jpeg" },
} as const;
export type CoverSize = keyof typeof COVER_SIZES;

/** Zero-padded episode segment (`e03`) — keeps keys sortable. */
export function episodeSegment(episode: number): string {
	if (!Number.isInteger(episode) || episode < 1 || episode > 999) {
		throw new Error(`episode number must be an integer 1–999, got ${episode}`);
	}
	return `e${String(episode).padStart(2, "0")}`;
}

/**
 * The public-bucket key of one cover file: `covers/<lang>/<slug>-<size>` for
 * a story or book, `covers/<lang>/<slug>-e<NN>-<size>` for a book episode.
 * The localized slug in the file name is deliberate (image search).
 */
export function coverAssetPath(
	lang: string,
	slug: string,
	size: CoverSize,
	episode?: number | null,
): string {
	const stem = episode ? `${slug}-${episodeSegment(episode)}` : slug;
	return `covers/${lang}/${stem}-${COVER_SIZES[size].suffix}`;
}

/** The documented shape of every cover key (the upload guard's validator). */
const COVER_KEY =
	/^covers\/[a-z]{2,8}\/[a-z0-9]+(?:-[a-z0-9]+)*-(?:512\.webp|768\.webp|1200\.webp|1400\.jpg|og\.jpg)$/;

export function isCoverKey(key: string): boolean {
	return COVER_KEY.test(key);
}

/** The per-story cover object under the public bucket's covers/ prefix. */
export function coverPath(lang: string, slug: string): string {
	return coverAssetPath(lang, slug, "512");
}

/**
 * The per-story Open Graph cover object (add-seo-base task 1.6, design
 * decision 6): the pipeline's OG JPEG in the same covers/ tree. Distinct
 * suffix from the player artwork so one produced cover set can serve both.
 */
export function coverOgPath(lang: string, slug: string): string {
	return coverAssetPath(lang, slug, "og");
}

/** Shared composition: validated (lang, slug) segments → absolute URL. */
function composeCoverUrl(
	publicAudioBaseUrl: string | null | undefined,
	lang: string,
	slug: string,
	path: string,
	version?: number | null,
): string | null {
	const base = publicAudioBaseUrl?.trim().replace(/\/+$/, "");
	if (!base) {
		return null;
	}
	if (!LANG_SEGMENT.test(lang) || !SLUG_SEGMENT.test(slug)) {
		return null;
	}
	// `undefined` = the legacy unversioned address; a number busts caches
	// (add-story-covers decision 8).
	const query = version === undefined ? "" : `?v=${version}`;
	return `${base}/${path}${query}`;
}

/**
 * The versioned absolute URL of one cover file (add-story-covers decision
 * 8): `<base>/covers/<lang>/<slug>[-eNN]-<size>?v=<version>`. Null when the
 * base is unset, a segment is not the documented shape, the episode number
 * is invalid, or `version` is null/not a positive integer (no published
 * cover — the caller falls back).
 */
export function coverAssetUrl(
	publicAudioBaseUrl: string | null | undefined,
	lang: string,
	slug: string,
	size: CoverSize,
	opts: { version: number | null | undefined; episode?: number | null },
): string | null {
	const { version, episode } = opts;
	if (version === null || version === undefined || !Number.isInteger(version) || version < 1) {
		return null;
	}
	try {
		return composeCoverUrl(
			publicAudioBaseUrl,
			lang,
			slug,
			coverAssetPath(lang, slug, size, episode),
			version,
		);
	} catch {
		return null;
	}
}

/**
 * The absolute artwork URL (512 WebP) for a story, or null when the public
 * audio base is unconfigured or the (lang, slug) segments are not the
 * documented shapes. Validating here keeps a corrupt slug from ever
 * reaching the lock screen as an artwork URL.
 *
 * `version` is the published `cover_version`: a number appends `?v=<n>`,
 * `null` means "no published cover" (→ null); omitted keeps the legacy
 * unversioned address.
 */
export function coverUrl(
	publicAudioBaseUrl: string | null | undefined,
	lang: string,
	slug: string,
	version?: number | null,
): string | null {
	if (version === null) {
		return null;
	}
	return composeCoverUrl(publicAudioBaseUrl, lang, slug, coverPath(lang, slug), version);
}

/**
 * The absolute Open Graph cover URL for a story (add-seo-base task 1.6) —
 * the same validation and version semantics as {@link coverUrl}. Pages fall
 * back to the site's default card on null.
 */
export function coverOgUrl(
	publicAudioBaseUrl: string | null | undefined,
	lang: string,
	slug: string,
	version?: number | null,
): string | null {
	if (version === null) {
		return null;
	}
	return composeCoverUrl(publicAudioBaseUrl, lang, slug, coverOgPath(lang, slug), version);
}

/** The cover columns shared by `story_i18n` and `chapter_i18n`. */
export type CoverFields = { coverVersion: number | null; coverAlt: string | null };

/**
 * A cover chosen for a page: which file set (`slug` + optional `episode`
 * segment) at which version, with its alt text.
 */
export type PublishedCover = {
	lang: string;
	/** Slug of the STORY version (cover files are named after the book). */
	slug: string;
	/** `null` for the story/book's own cover, the episode number otherwise. */
	episode: number | null;
	version: number;
	alt: string;
};

/**
 * The fallback chain (add-story-covers design decision 9): the episode's own
 * published cover, else the story/book's own, else null (default card, no
 * image element). A cover is published iff `coverVersion` is not null.
 */
export function resolvePublishedCover(input: {
	lang: string;
	slug: string;
	/** Fallback alt when a row has a version but no alt (should not happen). */
	fallbackAlt: string;
	story: CoverFields;
	episode?: { number: number; cover: CoverFields } | null;
}): PublishedCover | null {
	const { lang, slug, fallbackAlt, story, episode } = input;
	if (episode && episode.cover.coverVersion !== null) {
		return {
			lang,
			slug,
			episode: episode.number,
			version: episode.cover.coverVersion,
			alt: episode.cover.coverAlt ?? fallbackAlt,
		};
	}
	if (story.coverVersion !== null) {
		return {
			lang,
			slug,
			episode: null,
			version: story.coverVersion,
			alt: story.coverAlt ?? fallbackAlt,
		};
	}
	return null;
}

/** The URLs a page needs for a resolved cover (null when unbuildable). */
export type CoverUrls = {
	large: string;
	og: string;
	artwork: string;
	/** `srcset` of the page cover: 512, 768 and 1200 wide WebP. */
	srcSet: string;
	alt: string;
};

export function coverUrlsFor(
	publicAudioBaseUrl: string | null | undefined,
	cover: PublishedCover | null,
): CoverUrls | null {
	if (!cover) {
		return null;
	}
	const opts = { version: cover.version, episode: cover.episode };
	const large = coverAssetUrl(publicAudioBaseUrl, cover.lang, cover.slug, "1200", opts);
	const og = coverAssetUrl(publicAudioBaseUrl, cover.lang, cover.slug, "og", opts);
	const artwork = coverAssetUrl(publicAudioBaseUrl, cover.lang, cover.slug, "512", opts);
	const medium = coverAssetUrl(publicAudioBaseUrl, cover.lang, cover.slug, "768", opts);
	if (!(large && og && artwork && medium)) {
		return null;
	}
	const srcSet = `${artwork} 512w, ${medium} 768w, ${large} 1200w`;
	return { large, og, artwork, srcSet, alt: cover.alt };
}

/**
 * A listing card's cover (add-story-covers decision 11): the versioned 512
 * WebP and its approved alt text, or `src: null` (placeholder tile) when no
 * cover is published or the base is unconfigured.
 */
export function listingCover(
	publicAudioBaseUrl: string | null | undefined,
	lang: string,
	slug: string,
	fields: { coverVersion: number | null; coverAlt: string | null },
	fallbackAlt: string,
): { src: string | null; alt: string } {
	const src = coverAssetUrl(publicAudioBaseUrl, lang, slug, "512", {
		version: fields.coverVersion,
	});
	return { src, alt: fields.coverAlt?.trim() || fallbackAlt };
}
