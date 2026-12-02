import { NextResponse } from "next/server";

import { ENABLED_LANGUAGES } from "@/lib/languages";
import { getSiteUrl } from "@/lib/seo/site-url-server";
import { sitemapIndexXml } from "@/lib/seo/sitemap-xml";

// The sitemap index (seo-discovery "Sitemap discovery"): the per-language
// sitemaps stay the units of content; this is the single address to hand to
// Search Console and Bing. Dynamic like them, so the origin follows SITE_URL.
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
	const origin = await getSiteUrl();
	return new NextResponse(sitemapIndexXml(origin, ENABLED_LANGUAGES), {
		status: 200,
		headers: { "Content-Type": "application/xml" },
	});
}
