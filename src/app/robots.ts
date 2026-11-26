import type { MetadataRoute } from "next";

// Same build-time gate as the `X-Robots-Tag` header in next.config.ts
// (design.md decision 13): robots.ts is a build-time metadata route, so
// ALLOW_INDEXING must be present in the build environment. A build without
// the flag emits a disallow-all robots.txt — forgetting the configuration
// fails safe. Only `launch-free-mvp` sets the flag, and only for production.
const allowIndexing = process.env.ALLOW_INDEXING === "true";

export default function robots(): MetadataRoute.Robots {
	if (!allowIndexing) {
		// Block every crawler from the entire site.
		return { rules: { userAgent: "*", disallow: "/" } };
	}

	// Indexing allowed (only launch-free-mvp, production): the site is
	// crawlable, but the private dev surface, the API and the sign-in page
	// stay uncrawled (validation audit 2026-11-26, finding C7).
	return {
		rules: { userAgent: "*", allow: "/", disallow: ["/dev", "/api", "/signin"] },
	};
}
