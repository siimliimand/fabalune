/**
 * Podcast feed assembly (add-podcast-feed tasks 1.1, design decisions 4 and
 * 6–8) — the pure half of the per-language RSS route: the query layer's
 * published-tale rows composed into feed items, then the RSS 2.0
 * serialization with the iTunes namespace. Unit tests pin the XML shape,
 * escaping, the empty feed, the item mapping and ordering; the route handler
 * only validates the language, reads the origin, queries and serializes —
 * the same split as sitemap-xml.ts.
 *
 * Visibility rules are the query layer's job (listFeedItems): this module
 * trusts its result, exactly like the sitemap trusts listIndexablePages.
 */

import { r2KeySchema } from "../audio/r2-key";
import type { Lang } from "../languages";
import { coverAssetUrl } from "../player/artwork";
import { sectionPath } from "../sections";
import { siteUrl } from "./site-url";

/** One feed episode before composition: a tale row plus its ready master. */
export type PodcastItemEntry = {
	/** The episode title (`story_i18n.title`). */
	title: string;
	/** The version's slug — the episode's page address is composed from it. */
	slug: string;
	/** The episode description body (`story_i18n.summary`). */
	summary: string;
	/** The release instant (ms epoch): `reviewed_at` ?? `created_at`. */
	pubDate: number;
	/** The master's length in whole seconds (`itunes:duration`). */
	durationSeconds: number;
	/** The master's byte size (the enclosure's `length` attribute). */
	bytes: number;
	/** The master's storage key — validated before any URL is composed. */
	r2Key: string;
	/**
	 * The version's published `cover_version` (null = no published cover):
	 * the episode's `<itunes:image>` is the cover's 1400 JPEG at that version,
	 * omitted when there is none (apps fall back to the channel art).
	 */
	coverVersion: number | null;
};

/** Channel identity (decision 7): copy arrives translated, identity here. */
export type PodcastChannel = {
	title: string;
	/** The channel page URL — the language home. */
	link: string;
	/** The feed's own absolute URL (`<atom:link rel="self">`). */
	feedUrl: string;
	/** The show description; carries the AI-narration disclosure. */
	description: string;
	/** Absolute URL of the committed square channel art. */
	artUrl: string;
	ownerName: string;
	/**
	 * The `<itunes:owner>` email. Placeholder until the owner's directory
	 * identity exists (no email is published anywhere yet) — owner-updatable
	 * before submission, see the runbook's feed section.
	 */
	ownerEmail: string;
	language: string;
	category: string;
	subcategory: string;
	/** The `<copyright>` line. */
	copyright: string;
};

/** The directory categories the show publishes into (decision 7). */
export const PODCAST_CATEGORY = "Kids & Family";
export const PODCAST_SUBCATEGORY = "Stories for Children";

/**
 * The `<itunes:owner>` email (decision 7). PLACEHOLDER — no owner email
 * identity exists yet; the owner updates this before directory submission
 * (runbook, feed section). Apple requires the field even though no mail is
 * sent from it.
 */
export const PODCAST_OWNER_EMAIL = "hello@fabaluna.com";

/** The channel `<copyright>` line (the show's first year of publication). */
export const PODCAST_COPYRIGHT = "© 2026 Fabaluna";

/**
 * The channel art of one language: `public/podcast-art-<lang>.png`, generated
 * per language by scripts/generate-podcast-art.ts (its tagline is localized).
 */
export function podcastArtPath(lang: string): string {
	return `/podcast-art-${lang}.png`;
}

/**
 * One serialized episode: absolute addresses and the RFC-822 pubDate.
 * `pageUrl` doubles as the GUID (`isPermaLink="true"` — content-catalog
 * "Story addresses" guarantees the page address never changes, so no second
 * id convention is invented).
 */
export type PodcastFeedItem = {
	title: string;
	pageUrl: string;
	description: string;
	pubDate: string;
	enclosureUrl: string;
	enclosureBytes: number;
	durationSeconds: number;
	/** Absolute episode art URL, or null (no published cover). */
	imageUrl: string | null;
};

/**
 * The feed items of one language: page and enclosure addresses composed,
 * the episode description template filled ({summary} and {url} — the
 * translated template arrives from the `feed` message namespace), release
 * dates as RFC-822, ordered newest-first regardless of the query's row
 * order (decision 3). An entry whose r2 key fails the stream route's schema
 * is DROPPED, never serialized with a junk enclosure (decision 4).
 */
export function podcastFeedItems(
	origin: string,
	lang: string,
	audioBaseUrl: string,
	episodeDescriptionTemplate: string,
	entries: readonly PodcastItemEntry[],
): PodcastFeedItem[] {
	// The caller validates the language (the route's isLang guard); the
	// section-word tables are keyed by the enabled languages exactly.
	const storiesBase = sectionPath(lang as Lang, "stories");
	return entries
		.flatMap((entry) => {
			if (!r2KeySchema.safeParse(entry.r2Key).success) {
				return [];
			}
			const pageUrl = siteUrl(origin, `${storiesBase}/${entry.slug}`);
			return [
				{
					title: entry.title,
					pageUrl,
					description: episodeDescriptionTemplate
						.replaceAll("{summary}", entry.summary)
						.replaceAll("{url}", pageUrl),
					pubDate: new Date(entry.pubDate).toUTCString(),
					enclosureUrl: `${audioBaseUrl}/${entry.r2Key}`,
					enclosureBytes: entry.bytes,
					durationSeconds: entry.durationSeconds,
					imageUrl: coverAssetUrl(audioBaseUrl, lang, entry.slug, "1400", {
						version: entry.coverVersion,
					}),
				},
			];
		})
		.sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate));
}

/**
 * The serialized RSS 2.0 document for the channel and items (decision 8):
 * the iTunes namespace on `<rss>`, `episodic` type, explicit false, the
 * category block, the owner block, and channel art — Apple's acceptance
 * fields — plus one `<item>` per episode. An empty catalogue is still a
 * valid channel (the pre-launch production posture).
 */
export function podcastFeedXml(channel: PodcastChannel, items: readonly PodcastFeedItem[]): string {
	const itemXml = items
		.map((item) =>
			[
				"\t\t<item>",
				`\t\t\t<title>${escapeXml(item.title)}</title>`,
				`\t\t\t<guid isPermaLink="true">${escapeXml(item.pageUrl)}</guid>`,
				`\t\t\t<link>${escapeXml(item.pageUrl)}</link>`,
				`\t\t\t<pubDate>${item.pubDate}</pubDate>`,
				`\t\t\t<description>${escapeXml(item.description)}</description>`,
				`\t\t\t<enclosure url="${escapeXml(item.enclosureUrl)}" length="${item.enclosureBytes}" type="audio/mpeg"/>`,
				`\t\t\t<itunes:duration>${item.durationSeconds}</itunes:duration>`,
				"\t\t\t<itunes:episodeType>full</itunes:episodeType>",
				"\t\t\t<itunes:explicit>false</itunes:explicit>",
				...(item.imageUrl ? [`\t\t\t<itunes:image href="${escapeXml(item.imageUrl)}"/>`] : []),
				"\t\t</item>",
			].join("\n"),
		)
		.join("\n");
	return [
		`<?xml version="1.0" encoding="UTF-8"?>`,
		`<rss version="2.0" ${RSS_NAMESPACES}>`,
		"\t<channel>",
		`\t\t<title>${escapeXml(channel.title)}</title>`,
		`\t\t<link>${escapeXml(channel.link)}</link>`,
		// The feed's own address: validators and Podcast Index read it as the
		// canonical feed URL.
		`\t\t<atom:link href="${escapeXml(channel.feedUrl)}" rel="self" type="application/rss+xml"/>`,
		`\t\t<language>${escapeXml(channel.language)}</language>`,
		`\t\t<copyright>${escapeXml(channel.copyright)}</copyright>`,
		`\t\t<description>${escapeXml(channel.description)}</description>`,
		// Apple's required show tags (podcasters.apple.com, "A Podcaster's
		// Guide to RSS"): itunes:author names the show's creator and the
		// validator refuses a feed without it. Plain <author> is an
		// item-level RSS element and is not emitted at channel level.
		`\t\t<itunes:author>${escapeXml(channel.ownerName)}</itunes:author>`,
		"\t\t<itunes:type>episodic</itunes:type>",
		"\t\t<itunes:owner>",
		`\t\t\t<itunes:name>${escapeXml(channel.ownerName)}</itunes:name>`,
		`\t\t\t<itunes:email>${escapeXml(channel.ownerEmail)}</itunes:email>`,
		"\t\t</itunes:owner>",
		`\t\t<itunes:image href="${escapeXml(channel.artUrl)}"/>`,
		`\t\t<itunes:category text="${escapeXml(channel.category)}">`,
		`\t\t\t<itunes:category text="${escapeXml(channel.subcategory)}"/>`,
		"\t\t</itunes:category>",
		"\t\t<itunes:explicit>false</itunes:explicit>",
		// Podcasting 2.0: no other platform may import this feed as its own
		// (self-hosted, so it never needs unlocking for a host move).
		`\t\t<podcast:locked owner="${escapeXml(channel.ownerEmail)}">yes</podcast:locked>`,
		...(items.length > 0 ? [itemXml] : []),
		"\t</channel>",
		"</rss>",
		"",
	].join("\n");
}

/** The namespaces on `<rss>`: iTunes, Atom (self link), Podcasting 2.0. */
const RSS_NAMESPACES = [
	'xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"',
	'xmlns:atom="http://www.w3.org/2005/Atom"',
	'xmlns:podcast="https://podcastindex.org/namespace/1.0"',
].join(" ");

/** XML text escaping for text nodes and attribute values (& first). */
function escapeXml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}
