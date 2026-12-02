/**
 * JSON-LD builders (add-seo-base task 1.4, design decision 3) — plain
 * schema.org objects, no dependency. Pages render the serialized output in
 * `<script type="application/ld+json">` via {@link serializeJsonLd}, which
 * scrubs `<` exactly as the bundled JSON-LD guide prescribes (defence in
 * depth: the content is our own reviewed text, but a stray `<` must never
 * open a tag inside the script).
 *
 * The disclosure rule lives here: every audiobook node names its reader as
 * {@link AI_NARRATION_READBY} — the structured-data counterpart of the
 * mandatory "Narrated by AI voices" label (EU AI Act Art. 50). A null author
 * OMITS the author field — pages never invent one.
 */

/** A schema.org node: string keys, JSON-serializable values. */
export type JsonLdNode = Record<string, unknown>;

/** The reader named on every audiobook node — the AI-narration disclosure. */
export const AI_NARRATION_READBY = "Fabaluna AI voices";

/** The site name used on WebSite/Organization nodes. */
export const SITE_NAME = "Fabaluna";

/**
 * ISO 8601 duration from whole audio seconds: 30 → "PT30S", 60 → "PT1M",
 * 3661 → "PT1H1M1S". Null or non-positive input yields null (the field is
 * omitted when no ready audio is known).
 */
export function iso8601Duration(seconds: number | null | undefined): string | null {
	if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
		return null;
	}
	const whole = Math.floor(seconds);
	const h = Math.floor(whole / 3600);
	const m = Math.floor((whole % 3600) / 60);
	const s = whole % 60;
	const body = `${h ? `${h}H` : ""}${m ? `${m}M` : ""}${s ? `${s}S` : ""}`;
	return `PT${body || "0S"}`;
}

/**
 * The published cover as the work's image (add-story-covers 5.3, design
 * decision 9): the 1200×1200 WebP with the approved alt text as caption.
 */
export type CoverImageInput = { contentUrl: string; caption: string };

/** The `image` ImageObject, or undefined (omitted) when no cover is published. */
export function imageObject(cover: CoverImageInput | null | undefined): JsonLdNode | undefined {
	if (!cover) {
		return undefined;
	}
	return {
		"@type": "ImageObject",
		contentUrl: cover.contentUrl,
		width: 1200,
		height: 1200,
		caption: cover.caption,
	};
}

export type AudiobookInput = {
	name: string;
	description: string;
	/** The page language (BCP 47), e.g. "en". */
	inLanguage: string;
	/** Absolute URL of the page describing the audiobook. */
	url: string;
	/** The original work's author, or null (anonymous/traditional/original). */
	author: string | null;
	/** Summed ready-audio seconds, or null when no audio is ready. */
	durationSeconds: number | null;
	/** The free/paid reality: fully free → true (tales, fully-free books). */
	isAccessibleForFree: boolean;
	/** The published cover, or null/omitted (no `image` field). */
	image?: CoverImageInput | null;
};

/** The story-level Audiobook node (tale page, book overview). */
export function audiobookNode(input: AudiobookInput): JsonLdNode {
	const node: JsonLdNode = {
		"@context": "https://schema.org",
		"@type": "Audiobook",
		name: input.name,
		description: input.description,
		inLanguage: input.inLanguage,
		url: input.url,
		readBy: { "@type": "Organization", name: AI_NARRATION_READBY },
		isAccessibleForFree: input.isAccessibleForFree,
	};
	if (input.author) {
		node.author = { "@type": "Person", name: input.author };
	}
	const duration = iso8601Duration(input.durationSeconds);
	if (duration) {
		node.duration = duration;
	}
	const image = imageObject(input.image);
	if (image) {
		node.image = image;
	}
	return node;
}

export type ChapterAudiobookInput = {
	/** The episode's own title. */
	name: string;
	/** The book this episode belongs to (title + absolute page URL). */
	partOf: { name: string; url: string };
	inLanguage: string;
	/** Absolute URL of the episode page. */
	url: string;
	/** The episode's ready-audio seconds, or null. */
	durationSeconds: number | null;
	isAccessibleForFree: boolean;
	/** The resolved episode-or-book cover, or null/omitted. */
	image?: CoverImageInput | null;
};

/** The episode-level Audiobook node (episode page), `partOf` its book. */
export function chapterAudiobookNode(input: ChapterAudiobookInput): JsonLdNode {
	return {
		"@context": "https://schema.org",
		"@type": "Audiobook",
		name: input.name,
		inLanguage: input.inLanguage,
		url: input.url,
		readBy: { "@type": "Organization", name: AI_NARRATION_READBY },
		isAccessibleForFree: input.isAccessibleForFree,
		partOf: { "@type": "Audiobook", name: input.partOf.name, url: input.partOf.url },
		duration: iso8601Duration(input.durationSeconds) ?? undefined,
		image: imageObject(input.image),
	};
}

export type BreadcrumbItem = { label: string; href: string };

/**
 * The BreadcrumbList node from a page's existing breadcrumbs. `origin`
 * absolutizes the item hrefs, which pages build as root-relative paths.
 */
export function breadcrumbNode(origin: string, items: readonly BreadcrumbItem[]): JsonLdNode {
	return {
		"@context": "https://schema.org",
		"@type": "BreadcrumbList",
		itemListElement: items.map((item, index) => ({
			"@type": "ListItem",
			position: index + 1,
			name: item.label,
			item: absolute(origin, item.href),
		})),
	};
}

/** The WebSite node of a language home. */
export function websiteNode(input: { url: string; inLanguage: string | string[] }): JsonLdNode {
	return {
		"@context": "https://schema.org",
		"@type": "WebSite",
		name: SITE_NAME,
		url: input.url,
		inLanguage: input.inLanguage,
	};
}

/** The Organization node (home page). */
export function organizationNode(input: { url: string; description: string }): JsonLdNode {
	return {
		"@context": "https://schema.org",
		"@type": "Organization",
		name: SITE_NAME,
		url: input.url,
		description: input.description,
	};
}

/**
 * Serializes a node for a `<script type="application/ld+json">` payload:
 * `JSON.stringify` plus `<` scrubbing (the bundled JSON-LD guide).
 */
export function serializeJsonLd(node: JsonLdNode): string {
	return JSON.stringify(node).replace(/</g, "\\u003c");
}

/** Root-relative href → absolute URL (never double slashes). */
function absolute(origin: string, href: string): string {
	const cleanOrigin = origin.replace(/\/+$/, "");
	return href.startsWith("/") ? `${cleanOrigin}${href}` : `${cleanOrigin}/${href}`;
}
