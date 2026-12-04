import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";

import { getDbAsync } from "@/db/client";
import { listFeedItems } from "@/db/queries/content";
import { isLang } from "@/lib/languages";
import { SITE_NAME } from "@/lib/seo/jsonld";
import {
	PODCAST_CATEGORY,
	PODCAST_COPYRIGHT,
	PODCAST_OWNER_EMAIL,
	PODCAST_SUBCATEGORY,
	type PodcastChannel,
	podcastArtPath,
	podcastFeedItems,
	podcastFeedXml,
} from "@/lib/seo/podcast-feed";
import { siteUrl } from "@/lib/seo/site-url";
import { getSiteUrl } from "@/lib/seo/site-url-server";

// The per-language podcast feed (add-podcast-feed task 2.1, design decision
// 1): dynamic per request — the sitemap precedent applied a second time. One
// D1 read per directory poll (directories poll daily; negligible), and
// content-pipeline's "publishing a free tale's audio SHALL also add it to
// that language's podcast feed" holds with NO invalidation logic: the feed
// reads the database per request, so the first fetch after publish includes
// the tale.
//
// MECHANISM NOTE (plan §7.2 amendment): the plan's `feed:<lang>` revalidation
// tag stays intentionally unused — it was written for an ISR-cached feed.
// If directory traffic ever justifies caching, ISR + that tag is the
// documented upgrade path (a one-line addition to src/lib/cache-tags.ts).
export const dynamic = "force-dynamic";

export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ lang: string }> },
): Promise<NextResponse> {
	const { lang } = await params;
	if (!isLang(lang)) {
		// A disabled or unknown language has no feed — its address does not
		// exist (the "Feed addresses" requirement; the [lang] pages 404 the
		// same way).
		return new NextResponse("Not found", { status: 404 });
	}
	const [origin, db, audioBaseUrl, t] = await Promise.all([
		getSiteUrl(),
		getDbAsync(),
		getCloudflareContext({ async: true }).then(
			({ env }) =>
				(env as Cloudflare.Env & { PUBLIC_AUDIO_BASE_URL?: string }).PUBLIC_AUDIO_BASE_URL ?? "",
		),
		// Route handlers have no page locale context (no middleware, no
		// setRequestLocale here) — the locale rides explicitly, the documented
		// pattern of src/lib/i18n/request.ts.
		getTranslations({ locale: lang, namespace: "feed" }),
	]);
	const items = await listFeedItems(db, lang);
	const channel: PodcastChannel = {
		title: t("channelTitle"),
		link: siteUrl(origin, `/${lang}`),
		feedUrl: siteUrl(origin, `/${lang}/podcast.xml`),
		description: t("showDescription"),
		artUrl: siteUrl(origin, podcastArtPath(lang)),
		ownerName: SITE_NAME,
		ownerEmail: PODCAST_OWNER_EMAIL,
		language: lang,
		category: PODCAST_CATEGORY,
		subcategory: PODCAST_SUBCATEGORY,
		copyright: PODCAST_COPYRIGHT,
	};
	const xml = podcastFeedXml(
		channel,
		podcastFeedItems(origin, lang, audioBaseUrl, t("episodeDescription"), items),
	);
	return new NextResponse(xml, {
		status: 200,
		// The charset is explicit: without it browsers decode the UTF-8 body
		// as Windows-1252 ("—" rendered as "â€”").
		headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
	});
}
