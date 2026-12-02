import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Player } from "@/components/player/Player";
import { JsonLd } from "@/components/seo/JsonLd";
import { AboutBlock } from "@/components/story/AboutBlock";
import { BetaLabel } from "@/components/story/BetaLabel";
import { Breadcrumbs } from "@/components/story/Breadcrumbs";
import { CoverImage } from "@/components/story/CoverImage";
import { LockedPanel } from "@/components/story/LockedPanel";
import { OtherLanguages } from "@/components/story/OtherLanguages";
import { Paragraphs } from "@/components/story/Paragraphs";
import { isLang } from "@/lib/languages";
import { pagePath } from "@/lib/pages";
import { coverUrlsFor, resolvePublishedCover } from "@/lib/player/artwork";
import { getPublicAudioBaseUrl, resolveCoverOgUrl } from "@/lib/player/artwork-server";
import { getPlayerStrings } from "@/lib/player/page-strings";
import { resolveSection, sectionPath } from "@/lib/sections";
import { breadcrumbNode, chapterAudiobookNode } from "@/lib/seo/jsonld";
import { episodeVersionPaths, socialMetadata, storyVersionPaths } from "@/lib/seo/page-metadata";
import { getSiteUrl } from "@/lib/seo/site-url-server";
import { getStoryPage } from "@/lib/stories";

export async function generateStaticParams() {
	return [];
}

export const dynamicParams = true;

/** The canonical episode parameter: a positive integer without leading zeros. */
const EPISODE_PATTERN = /^[1-9]\d*$/;

export async function generateMetadata({
	params,
}: {
	params: Promise<{ lang: string; section: string; slug: string; episode: string }>;
}): Promise<Metadata> {
	const { lang, section, slug, episode } = await params;
	if (
		!isLang(lang) ||
		resolveSection(lang, section) !== "stories" ||
		!EPISODE_PATTERN.test(episode)
	) {
		return {};
	}
	const page = await getStoryPage(lang, slug);
	if (page?.story.type !== "book") {
		return {};
	}
	const number = Number(episode);
	const chapter = page.chapters.find(({ chapter }) => chapter.number === number);
	if (!chapter) {
		return {};
	}
	const origin = await getSiteUrl();
	const episodeHref = `${sectionPath(lang, "stories")}/${slug}/${number}`;
	// chapter_i18n carries no SEO columns (migration 0002): fall back to
	// the episode title and the story summary.
	const title = `${chapter.i18n.title} — ${page.i18n.title}`;
	const description = page.i18n.summary;
	const metadata: Metadata = {
		title,
		description,
		...socialMetadata({
			origin,
			path: episodeHref,
			title,
			description,
			lang,
			// The same episode in each published sibling that has it.
			versions: episodeVersionPaths(page.siblings, page.siblingChapters, number),
			// Episode cover → book cover → default card, decided from D1
			// (add-story-covers decision 8/9).
			imageUrl: await resolveCoverOgUrl(
				resolvePublishedCover({
					lang,
					slug,
					fallbackAlt: title,
					story: page.i18n,
					episode: { number, cover: chapter.i18n },
				}),
			),
		}),
	};
	if (page.i18n.status === "beta") {
		metadata.robots = { index: false, follow: false };
	}
	return metadata;
}

/**
 * The episode page (content-catalog "Story addresses"): digits-only episode
 * parameter — anything else 404s — out-of-range numbers 404, and a tale (no
 * episodes; its single chapter is the tale page) 404s too. A free episode
 * renders text plus the player; a paid episode renders the SAME text with
 * the LockedPanel instead of the player (the access model: text stays free
 * to read, audio is the subscription line), per design decision 6.
 */
export default async function EpisodePage({
	params,
}: {
	params: Promise<{ lang: string; section: string; slug: string; episode: string }>;
}) {
	const { lang, section, slug, episode } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);
	if (resolveSection(lang, section) !== "stories" || !EPISODE_PATTERN.test(episode)) {
		notFound();
	}

	const page = await getStoryPage(lang, slug);
	if (page?.story.type !== "book") {
		notFound();
	}
	const number = Number(episode);
	const index = page.chapters.findIndex(({ chapter }) => chapter.number === number);
	const current = page.chapters[index];
	if (index === -1 || !current) {
		notFound();
	}
	const { i18n, audio, isFree } = current;
	const t = await getTranslations("story");
	const origin = await getSiteUrl();
	const storiesBase = sectionPath(lang, "stories");
	const bookHref = `${storiesBase}/${slug}`;
	const episodeHref = (episodeNumber: number) => `${bookHref}/${episodeNumber}`;
	const coverUrls = coverUrlsFor(
		await getPublicAudioBaseUrl(),
		resolvePublishedCover({
			lang,
			slug,
			fallbackAlt: `${i18n.title} — ${page.i18n.title}`,
			story: page.i18n,
			episode: { number, cover: i18n },
		}),
	);
	const previous = page.chapters[index - 1];
	const next = page.chapters[index + 1];

	const breadcrumbs = [
		{ label: t("breadcrumbHome"), href: `/${lang}` },
		{ label: t("breadcrumbStories"), href: storiesBase },
		{ label: page.i18n.title, href: bookHref },
		{ label: t("episode", { number }), href: episodeHref(number) },
	];

	return (
		<article className="py-4">
			{/* Structured data: the chapter audiobook (partOf its book) and the
			    trail (task 2.2). isAccessibleForFree follows the chapter's own
			    boundary, not the book's. */}
			<JsonLd
				node={chapterAudiobookNode({
					name: i18n.title,
					partOf: { name: page.i18n.title, url: `${origin}${bookHref}` },
					inLanguage: lang,
					url: `${origin}${episodeHref(number)}`,
					durationSeconds: audio?.durationS ?? null,
					isAccessibleForFree: isFree,
					image: coverUrls ? { contentUrl: coverUrls.large, caption: coverUrls.alt } : null,
				})}
			/>
			<JsonLd node={breadcrumbNode(origin, breadcrumbs)} />
			<Breadcrumbs items={breadcrumbs} />
			<p className="mt-3 text-sm text-neutral-500">
				<Link href={bookHref} className="hover:underline">
					{page.i18n.title}
				</Link>{" "}
				{page.i18n.status === "beta" && <BetaLabel />}
			</p>
			<h1 className="mt-1 text-3xl font-semibold">{i18n.title}</h1>
			{coverUrls && (
				<CoverImage src={coverUrls.large} srcSet={coverUrls.srcSet} alt={coverUrls.alt} />
			)}
			<OtherLanguages
				lang={lang}
				versions={storyVersionPaths(page.siblings, (siblingLang) =>
					sectionPath(siblingLang, "stories"),
				)}
			/>

			{isFree ? (
				audio && (
					<Player
						assetId={audio.id}
						chapterId={current.chapter.id}
						chapterI18nId={current.i18n.id}
						title={i18n.title}
						storyTitle={page.i18n.title}
						label={`${t("listenEpisode", { number })}: ${i18n.title}`}
						// Autoplay hands off ONLY to a free next episode with
						// ready audio; a locked or absent one stops — and when
						// the stop is the paywall's, the player says where the
						// story went (lockedNextHref below).
						nextHref={next?.isFree && next.audio ? episodeHref(next.chapter.number) : null}
						lockedNextHref={
							next && !(next.isFree && next.audio) ? episodeHref(next.chapter.number) : null
						}
						artworkUrl={coverUrls?.artwork ?? null}
						strings={await getPlayerStrings()}
						durationS={audio.durationS}
						// A chapter's end belongs to autoplay or the locked stop.
						endPresentation="none"
					/>
				)
			) : (
				<LockedPanel />
			)}
			{isFree && !audio && <p className="mt-4 text-sm text-neutral-500">{t("audioPending")}</p>}

			<div className="mt-4 max-w-prose space-y-4 text-lg leading-relaxed text-neutral-900">
				<Paragraphs md={i18n.textMd} />
			</div>

			{/* A fixed three-column grid (refine-bedtime-ritual decision 8): "All
			    chapters" holds the centre on every chapter, first and last
			    included; each link is a 44 px target for one-handed use. */}
			<nav aria-label={t("episodes")} className="mt-8 grid grid-cols-3 items-center text-sm">
				<div>
					{previous && (
						<Link
							href={episodeHref(previous.chapter.number)}
							className="inline-flex min-h-11 items-center hover:underline"
						>
							← {t("previousEpisode")}
						</Link>
					)}
				</div>
				<div className="text-center">
					<Link href={bookHref} className="inline-flex min-h-11 items-center hover:underline">
						{t("allEpisodes")}
					</Link>
				</div>
				<div className="text-right">
					{next && (
						<Link
							href={episodeHref(next.chapter.number)}
							className="inline-flex min-h-11 items-center hover:underline"
						>
							{t("nextEpisode")} →
						</Link>
					)}
				</div>
			</nav>

			<AboutBlock
				aboutMd={page.i18n.aboutMd}
				editedBy={page.i18n.editedBy}
				reviewedBy={page.i18n.reviewedBy}
				policyHref={pagePath(lang, "editorial-policy")}
				hasCover={coverUrls !== null}
				isBook
			/>
		</article>
	);
}
