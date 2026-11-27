/**
 * Site-origin composition for SEO addresses (add-seo-base task 1.2, design
 * decision 1) — the pure half of the site-url split (the async server read
 * lives in site-url-server.ts, mirroring artwork.ts/artwork-server.ts).
 *
 * Canonical URLs, og:url, sitemap locs and robots sitemap references all
 * need an absolute origin. The origin comes from the SITE_URL environment
 * value; when it is missing or unusable the DEFAULT_SITE_URL below applies —
 * the fixed production origin, the same fail-safe constant robots.ts bakes
 * at build time. Every consumer composes paths through `siteUrl` so a
 * trailing slash in the configured value can never produce double slashes.
 */

/** The fail-safe origin: only production is ever canonical for SEO. */
export const DEFAULT_SITE_URL = "https://fabaluna.com";

/**
 * Normalizes a configured SITE_URL: trims whitespace and trailing slashes.
 * Returns null for an empty value, so the caller can fall back to
 * {@link DEFAULT_SITE_URL}.
 */
export function normalizeSiteUrl(value: string | null | undefined): string | null {
	const trimmed = value?.trim().replace(/\/+$/, "");
	return trimmed ? trimmed : null;
}

/**
 * The absolute URL of a site path: `siteUrl("https://fabaluna.com", "/en")`
 * → "https://fabaluna.com/en". The path may or may not start with a slash;
 * a configured origin never ends with one (see {@link normalizeSiteUrl}),
 * and the default constant does not either.
 */
export function siteUrl(origin: string, path: string): string {
	const cleanPath = path.startsWith("/") ? path : `/${path}`;
	return `${normalizeSiteUrl(origin) ?? DEFAULT_SITE_URL}${cleanPath}`;
}
