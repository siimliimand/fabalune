/**
 * JSON-LD builders (add-seo-base task 1.4, design decision 3) — plain
 * schema.org objects, no dependency. Pages render the serialized output in
 * `<script type="application/ld+json">` via {@link serializeJsonLd}, which
 * scrubs `<` exactly as the bundled JSON-LD guide prescribes (defence in
 * depth: the content is our own reviewed text, but a stray `<` must never
 * open a tag inside the script).
 *
 * The disclosure rule lives here: every audiobook node names its reader as
 * {@link AI_NARRATION_READBY} and says so in its description — the
 * structured-data counterpart of the mandatory "Narrated by AI voices" label
 * (EU AI Act Art. 50). schema.org types `readBy` as a Person, so the node is
 * a Person (a validator warns on an Organization); the name states what it
 * is and the human editor and reviewer are named separately. A null author
 * OMITS the author field — pages never invent one.
 */

/** A schema.org node: string keys, JSON-serializable values. */
export type JsonLdNode = Record<string, unknown>;

/** The reader named on every audiobook node — the AI-narration disclosure. */
export const AI_NARRATION_READBY = "Fabaluna AI voices";

/** The site name used on WebSite/Organization nodes. */
export const SITE_NAME = "Fabaluna";

/** The organization node's stable identifier under an origin. */
export function organizationId(origin: string): string {
	return `${origin.replace(/\/+$/, "")}/#organization`;
}

/** The AI reader as a schema.org Person (readBy's expected type). */
function aiReader(): JsonLdNode {
	return { "@type": "Person", name: AI_NARRATION_READBY };
}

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
	/** The site's origin: names the publisher Organization. */
	origin?: string;
	/** ISO 8601 dates of this language version; omitted when unknown. */
	datePublished?: string | null;
	dateModified?: string | null;
	/** Recommended age bracket (inclusive) → typicalAgeRange and audience. */
	ageMin?: number;
	ageMax?: number;
	/** The localized genre label (e.g. "Classic children's story"). */
	genre?: string;
	/** The original work this retelling is based on. */
	basedOn?: { name: string; author?: string | null } | null;
	/** The named human editor of the about block. */
	editor?: string | null;
	/** The native-language reviewer who signed off. */
	reviewer?: string | null;
	/** The localized sentence "Narrated by AI voices." appended to the description. */
	narrationStatement?: string;
};

/** The story-level Audiobook node (tale page, book overview). */
export function audiobookNode(input: AudiobookInput): JsonLdNode {
	const node: JsonLdNode = {
		"@context": "https://schema.org",
		"@type": "Audiobook",
		name: input.name,
		description: input.narrationStatement
			? `${input.description} ${input.narrationStatement}`
			: input.description,
		inLanguage: input.inLanguage,
		url: input.url,
		readBy: aiReader(),
		isAccessibleForFree: input.isAccessibleForFree,
	};
	if (input.author) {
		node.author = { "@type": "Person", name: input.author };
	}
	if (input.origin) {
		node.publisher = {
			"@type": "Organization",
			"@id": organizationId(input.origin),
			name: SITE_NAME,
			url: input.origin,
		};
	}
	if (input.datePublished) {
		node.datePublished = input.datePublished;
	}
	if (input.dateModified) {
		node.dateModified = input.dateModified;
	}
	if (input.ageMin !== undefined && input.ageMax !== undefined) {
		node.typicalAgeRange = `${input.ageMin}-${input.ageMax}`;
		node.audience = {
			"@type": "PeopleAudience",
			suggestedMinAge: input.ageMin,
			suggestedMaxAge: input.ageMax,
		};
	}
	if (input.genre) {
		node.genre = input.genre;
	}
	if (input.basedOn?.name) {
		node.isBasedOn = {
			"@type": "CreativeWork",
			name: input.basedOn.name,
			...(input.basedOn.author
				? { author: { "@type": "Person", name: input.basedOn.author } }
				: {}),
		};
	}
	if (input.editor) {
		node.editor = { "@type": "Person", name: input.editor };
	}
	if (input.reviewer) {
		node.contributor = {
			"@type": "Person",
			name: input.reviewer,
			roleName: "Native-language reviewer",
		};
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
		readBy: aiReader(),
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
export function organizationNode(input: {
	url: string;
	description: string;
	/** Absolute address of the logo image. */
	logo?: string;
	/** Absolute address of the editorial policy page (publishing principles). */
	publishingPrinciples?: string;
}): JsonLdNode {
	return {
		"@context": "https://schema.org",
		"@type": "Organization",
		"@id": organizationId(input.url),
		name: SITE_NAME,
		url: input.url,
		description: input.description,
		...(input.logo ? { logo: input.logo } : {}),
		...(input.publishingPrinciples ? { publishingPrinciples: input.publishingPrinciples } : {}),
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

/** The ItemList node of a listing page (hubs): ordered absolute addresses. */
export function itemListNode(
	origin: string,
	items: ReadonlyArray<{ name: string; href: string }>,
): JsonLdNode {
	return {
		"@context": "https://schema.org",
		"@type": "ItemList",
		numberOfItems: items.length,
		itemListElement: items.map((item, index) => ({
			"@type": "ListItem",
			position: index + 1,
			name: item.name,
			url: absolute(origin, item.href),
		})),
	};
}
