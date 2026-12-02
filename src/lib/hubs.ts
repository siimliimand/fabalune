/**
 * The length and age hub pages (content-catalog "Length and age hubs",
 * fix-site-review-findings task 3.9): computed listings — "short bedtime
 * stories", "stories for ages 3–5" — that answer how a parent actually
 * searches. They are not stored collections: each hub is a filter over the
 * published catalog, so it fills itself as stories are published.
 *
 * Addresses live under their own section word (`/en/browse/…`,
 * `/de/entdecken/…`), never beside story slugs, so a hub can never collide
 * with a story's address. Pure module (no database imports) — the hub
 * definitions are read by the pages, the sitemap and the unit tests.
 */

import type { Lang } from "./languages";
import { LENGTH_BUCKET_THRESHOLDS, type LengthBucket } from "./length-buckets";
import { sectionPath } from "./sections";

/** A hub with fewer published stories than this is noindex and unlisted. */
export const MIN_INDEXABLE_HUB_STORIES = 3;

export type HubFilter = {
	lengthBucket?: LengthBucket;
	ageMin?: number;
	ageMax?: number;
};

export type HubDef = {
	/** Stable key: the message namespace (`hubs.items.<key>`) and the cache key. */
	key: string;
	kind: "length" | "age";
	/** The address slug per language. */
	slugs: Record<Lang, string>;
	filter: HubFilter;
};

const { shortMaxMinutes: SHORT, mediumMaxMinutes: MEDIUM } = LENGTH_BUCKET_THRESHOLDS;

export const HUBS: readonly HubDef[] = [
	{
		key: "short",
		kind: "length",
		slugs: { en: `under-${SHORT}-minutes`, de: `unter-${SHORT}-minuten` },
		filter: { lengthBucket: "short" },
	},
	{
		key: "medium",
		kind: "length",
		slugs: { en: `${SHORT}-to-${MEDIUM}-minutes`, de: `${SHORT}-bis-${MEDIUM}-minuten` },
		filter: { lengthBucket: "medium" },
	},
	{
		key: "long",
		kind: "length",
		slugs: { en: `over-${MEDIUM}-minutes`, de: `ueber-${MEDIUM}-minuten` },
		filter: { lengthBucket: "long" },
	},
	{
		key: "ages3to5",
		kind: "age",
		slugs: { en: "ages-3-to-5", de: "alter-3-bis-5" },
		filter: { ageMin: 3, ageMax: 5 },
	},
	{
		key: "ages6to8",
		kind: "age",
		slugs: { en: "ages-6-to-8", de: "alter-6-bis-8" },
		filter: { ageMin: 6, ageMax: 8 },
	},
	{
		key: "ages9to12",
		kind: "age",
		slugs: { en: "ages-9-to-12", de: "alter-9-bis-12" },
		filter: { ageMin: 9, ageMax: 12 },
	},
];

/** The hub with this per-language slug, or undefined. */
export function hubBySlug(lang: Lang, slug: string): HubDef | undefined {
	return HUBS.find((hub) => hub.slugs[lang] === slug);
}

/** The root-relative address of a hub in a language. */
export function hubPath(lang: Lang, hub: HubDef): string {
	return `${sectionPath(lang, "browse")}/${hub.slugs[lang]}`;
}
