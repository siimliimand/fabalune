import { NextResponse } from "next/server";

import { getDbAsync } from "@/db/client";
import { listIndexablePages } from "@/db/queries/content";
import { HUBS, hubPath, MIN_INDEXABLE_HUB_STORIES } from "@/lib/hubs";
import { isLang } from "@/lib/languages";
import { getPublicAudioBaseUrl } from "@/lib/player/artwork-server";
import { getSiteUrl } from "@/lib/seo/site-url-server";
import { languageSitemapEntries, sitemapXml } from "@/lib/seo/sitemap-xml";
import { getHubStories } from "@/lib/stories";

// One sitemap per language, dynamic per request (add-seo-base design
// decision 4): one D1 read per crawler hit, and the "SHALL update it when
// content is published" requirement holds with no cache wiring at all —
// the pipeline's publish step needs no sitemap invalidation logic.
//
// MECHANISM NOTE (design.md decision 4 amendment): the task text named
// `src/app/[lang]/sitemap.ts`, but a single sitemap handler receives NO
// route parameters (next@16's metadata-route loader calls `handler()` bare),
// so it cannot know its language — every /<lang>/sitemap.xml would serve
// identical content. This route handler is the same contract at the same
// addresses, with the language from the segment.
export const dynamic = "force-dynamic";

export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ lang: string }> },
): Promise<NextResponse> {
	const { lang } = await params;
	if (!isLang(lang)) {
		// A disabled or unknown language has no pages to list — its sitemap
		// does not exist (the [lang] pages 404 the same way).
		return new NextResponse("Not found", { status: 404 });
	}
	const [origin, db, coverBase] = await Promise.all([
		getSiteUrl(),
		getDbAsync(),
		getPublicAudioBaseUrl(),
	]);
	const pages = await listIndexablePages(db, lang);
	// Length/age hubs with fewer than three stories are noindex, so they stay
	// out of the sitemap (content-catalog "Length and age hubs").
	const counts = await Promise.all(HUBS.map((hub) => getHubStories(lang, hub)));
	const browse = HUBS.filter(
		(_, index) => (counts[index]?.length ?? 0) >= MIN_INDEXABLE_HUB_STORIES,
	).map((hub) => hubPath(lang, hub));
	const xml = sitemapXml(
		languageSitemapEntries(origin, lang, { ...pages, browse }, undefined, coverBase),
	);
	return new NextResponse(xml, {
		status: 200,
		headers: { "Content-Type": "application/xml" },
	});
}
