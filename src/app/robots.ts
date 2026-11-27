import type { MetadataRoute } from "next";

import { ENABLED_LANGUAGES } from "@/lib/languages";
import { crawlerPolicy } from "@/lib/seo/crawler-policy";

// Same build-time gate as the `X-Robots-Tag` header in next.config.ts
// (platform-foundation decision 13): robots.ts is a build-time metadata
// route, so ALLOW_INDEXING must be present in the build environment. A build
// without the flag emits a disallow-all robots.txt — forgetting the
// configuration fails safe. Only `launch-free-mvp` sets the flag, and only
// for production — which is why the sitemap references (emitted ONLY in the
// allow branch) can use a fixed build-time origin constant (add-seo-base
// decision 1): production's origin is fabaluna.com, full stop.
const allowIndexing = process.env.ALLOW_INDEXING === "true";
const BUILD_ORIGIN = "https://fabaluna.com";

export default function robots(): MetadataRoute.Robots {
	// The policy module owns both branches (design decision 5): the
	// disallow-all branch stays sitemap-free; the allow branch disallows the
	// dev surface, API, sign-in and the account/admin areas ahead of those
	// routes existing, allows the site plan's AI crawlers, and references
	// every enabled language's per-language sitemap.
	return crawlerPolicy({
		allowIndexing,
		origin: BUILD_ORIGIN,
		languages: ENABLED_LANGUAGES,
	});
}
