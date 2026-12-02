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
import { EpisodeListItem } from "@/components/story/EpisodeListItem";
import { FavoriteToggle } from "@/components/story/FavoriteToggle";
import { OtherLanguages } from "@/components/story/OtherLanguages";
import { Paragraphs } from "@/components/story/Paragraphs";
import { StoryCard } from "@/components/story/StoryCard";
import { displayMinutes } from "@/db/queries/content";
import type { Lang } from "@/lib/languages";
import { isLang } from "@/lib/languages";
import { pagePath } from "@/lib/pages";
import { coverUrlsFor, listingCover, resolvePublishedCover } from "@/lib/player/artwork";
import { getPublicAudioBaseUrl, resolveCoverOgUrl } from "@/lib/player/artwork-server";
import { getPlayerStrings } from "@/lib/player/page-strings";
import { resolveSection, sectionPath } from "@/lib/sections";
import { audiobookNode, breadcrumbNode } from "@/lib/seo/jsonld";
import { collectionVersionPaths, socialMetadata, storyVersionPaths } from "@/lib/seo/page-metadata";
import { getSiteUrl } from "@/lib/seo/site-url-server";
import { getCollectionPage, getStoryPage } from "@/lib/stories";
import { HubView, hubMetadata } from "./hub";

export async function generateStaticParams() {
	return [];
}

export const dynamicParams = true;

export async function generateMetadata({
	params,
}: {
	params: Promise<{ lang: string; section: string; slug: string }>;
}): Promise<Metadata> {
	const { lang, section, slug } = await params;
	if (!isLang(lang)) {
		return {};
	}
	const resolved = resolveSection(lang, section);
	if (resolved === "stories") {
		// The cached story payload also feeds the page render below.
		const page = await getStoryPage(lang, slug);
		if (!page) {
			return {};
		}
		const origin = await getSiteUrl();
		// A tale's title names its listening length and ages, so titles differ
		// from page to page (task 3.8); books and tales without a known
		// length keep the editorial SEO title.
		const metaT = await getTranslations({ locale: lang, namespace: "story" });
		const tuneMinutes = page.chapters.map(({ audio, i18n }) =>
			displayMinutes(audio?.durationS ?? null, i18n.estMinutes),
		);
		const tuneTotal = tuneMinutes.every((minutes) => minutes === null)
			? null
			: tuneMinutes.reduce<number>((sum, minutes) => sum + (minutes ?? 0), 0);
		const title =
			page.story.type === "tale" && tuneTotal !== null
				? metaT("seoTitleTale", {
						title: page.i18n.title,
						minutes: tuneTotal,
						min: page.story.ageMin,
						max: page.story.ageMax,
					})
				: (page.i18n.seoTitle ?? page.i18n.title);
		const description = page.i18n.seoDesc ?? page.i18n.summary;
		const metadata: Metadata = {
			title,
			description,
			// The hreflang cluster: the story's PUBLISHED sibling versions
			// (enabled languages only), self + x-default included.
			...socialMetadata({
				origin,
				path: `${sectionPath(lang, "stories")}/${slug}`,
				title,
				description,
				lang,
				versions: storyVersionPaths(page.siblings, (siblingLang) =>
					sectionPath(siblingLang, "stories"),
				),
				// The story's cover when D1 records a published one; the default
				// card otherwise (add-story-covers decision 8).
				imageUrl: await resolveCoverOgUrl(
					resolvePublishedCover({
						lang,
						slug,
						fallbackAlt: page.i18n.title,
						story: page.i18n,
					}),
				),
			}),
		};
		if (page.i18n.status === "beta") {
			// Localization spec "Beta versions": noindex + visible label.
			metadata.robots = { index: false, follow: false };
		}
		return metadata;
	}
	if (resolved === "browse") {
		return hubMetadata(lang, slug);
	}
	if (resolved === "collections") {
		const page = await getCollectionPage(lang, slug);
		if (!page) {
			return {};
		}
		const origin = await getSiteUrl();
		const title = `${page.i18n.name} — Fabaluna`;
		const metadata: Metadata = {
			title,
			description: page.i18n.name,
			...socialMetadata({
				origin,
				path: `${sectionPath(lang, "collections")}/${slug}`,
				title,
				description: page.i18n.name,
				lang,
				// The hub's own per-language slugs, only where that hub has a
				// listed member (a sibling without one is not indexable).
				versions: collectionVersionPaths(page.siblings),
			}),
		};
		if (page.stories.length === 0) {
			// An empty hub is not an indexable page (it is also absent from
			// the sitemap).
			metadata.robots = { index: false, follow: true };
		}
		return metadata;
	}
	return {};
}

/**
 * One [slug] page branches on the resolved section and the story's type —
 * the three shapes share their data loads (getStoryPage/getCollectionPage)
 * and differ only in presentation (design decision 2's route table):
 *
 * - stories + tale: the tale page — full text, free player, about block.
 * - stories + book: the book overview — episode list with free/paid markers.
 * - collections: the collection hub — the collection's published stories.
 *
 * Unknown section/slug combinations 404 via the wrappers' null (drafts,
 * restricted versions, unknown slugs).
 */
export default async function StoryPage({
	params,
}: {
	params: Promise<{ lang: string; section: string; slug: string }>;
}) {
	const { lang, section, slug } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);
	const resolved = resolveSection(lang, section);
	if (resolved === null) {
		notFound();
	}

	if (resolved === "collections") {
		return <CollectionHub lang={lang} slug={slug} />;
	}
	if (resolved === "browse") {
		return <HubView lang={lang} slug={slug} />;
	}
	return <StoryOrBook lang={lang} slug={slug} storiesBase={sectionPath(lang, "stories")} />;
}

async function StoryOrBook({
	lang,
	slug,
	storiesBase,
}: {
	lang: Lang;
	slug: string;
	storiesBase: string;
}) {
	const page = await getStoryPage(lang, slug);
	if (!page) {
		notFound();
	}
	const t = await getTranslations("story");
	const betaT = await getTranslations("beta");
	const disclosureT = await getTranslations("disclosure");
	const favT = await getTranslations("account");
	const isBook = page.story.type === "book";
	const policyHref = pagePath(lang, "editorial-policy");
	const origin = await getSiteUrl();
	const pageHref = `${storiesBase}/${slug}`;
	// The published cover (own story_i18n cover or none), as URLs; null → no
	// image element, no JSON-LD image, default card.
	const coverBase = await getPublicAudioBaseUrl();
	const coverUrls = coverUrlsFor(
		coverBase,
		resolvePublishedCover({ lang, slug, fallbackAlt: page.i18n.title, story: page.i18n }),
	);

	const breadcrumbs = [
		{ label: t("breadcrumbHome"), href: `/${lang}` },
		{ label: t("breadcrumbStories"), href: storiesBase },
		{ label: page.i18n.title, href: pageHref },
	];

	const episodeHref = (number: number) => `${storiesBase}/${slug}/${number}`;

	const storyFacts = [
		page.story.originalAuthor ? t("originalBy", { author: page.story.originalAuthor }) : null,
		page.story.sourceCollection ? t("fromSource", { source: page.story.sourceCollection }) : null,
		page.i18n.reviewedBy ? t("reviewedBy", { name: page.i18n.reviewedBy }) : null,
	]
		.filter((part): part is string => part !== null)
		.join(" · ");

	// The audiobook's free/paid reality: a tale is fully free; a book is
	// free only when every chapter of the language version is (design
	// decision 3). Duration is the summed ready audio, null when none.
	const totalAudioSeconds = page.chapters.reduce((sum, chapter) => {
		return sum + (chapter.audio?.durationS ?? 0);
	}, 0);
	// The displayed length (content-catalog "Displayed story length"): per
	// chapter, the narration's minutes or else the estimate, summed.
	const chapterMinutes = page.chapters.map(({ audio, i18n }) =>
		displayMinutes(audio?.durationS ?? null, i18n.estMinutes),
	);
	const totalMinutes = chapterMinutes.every((minutes) => minutes === null)
		? null
		: chapterMinutes.reduce<number>((sum, minutes) => sum + (minutes ?? 0), 0);
	const firstChapter = page.chapters[0];
	const isAccessibleForFree = isBook
		? page.chapters.length > 0 && page.story.freeChapters >= page.chapters.length
		: true;

	return (
		<article className="py-4">
			{/* Structured data: the audiobook and the address trail (task 2.2).
			    The AI-narration disclosure rides in the node's readBy field. */}
			<JsonLd
				node={audiobookNode({
					name: page.i18n.title,
					description: page.i18n.seoDesc ?? page.i18n.summary,
					inLanguage: lang,
					url: `${origin}${pageHref}`,
					author: page.story.originalAuthor,
					durationSeconds: totalAudioSeconds > 0 ? totalAudioSeconds : null,
					isAccessibleForFree,
					image: coverUrls ? { contentUrl: coverUrls.large, caption: coverUrls.alt } : null,
					origin,
					datePublished: new Date(page.i18n.publishedAt ?? page.story.createdAt).toISOString(),
					dateModified: new Date(page.i18n.updatedAt ?? page.story.updatedAt).toISOString(),
					ageMin: page.story.ageMin,
					ageMax: page.story.ageMax,
					genre: t("genre"),
					basedOn: page.story.sourceCollection
						? { name: page.story.sourceCollection, author: page.story.originalAuthor }
						: null,
					editor: page.i18n.editedBy,
					reviewer: page.i18n.reviewedBy,
					narrationStatement: disclosureT("narrated"),
				})}
			/>
			<JsonLd node={breadcrumbNode(origin, breadcrumbs)} />
			<Breadcrumbs items={breadcrumbs} />
			{/* Title and favorites heart share one row (2026-12-02 critique: the
			    heart floated alone between the breadcrumb and the title). The
			    heart resolves client-side — the page's ISR-cached HTML holds no
			    user state (add-free-accounts task 3.3). */}
			<div className="flex items-start justify-between gap-3">
				<h1 className="mt-1 text-3xl font-semibold">
					{page.i18n.title} {page.i18n.status === "beta" && <BetaLabel />}
				</h1>
				<div className="shrink-0">
					<FavoriteToggle
						storyId={page.story.id}
						lang={lang}
						returnPath={pageHref}
						strings={{
							add: favT("favoriteAdd"),
							remove: favT("favoriteRemove"),
							signIn: favT("favoriteSignIn"),
						}}
					/>
				</div>
			</div>
			<p className="mt-2 max-w-prose text-neutral-600">{page.i18n.summary}</p>
			<p className="mt-2 text-sm text-neutral-500">
				{/* Length leads, as on the tonight card: "is this the right length
				    for tonight" is the question (refine-bedtime-ritual 3.5). */}
				{totalMinutes !== null && (
					<>
						{t("minutesApprox", { minutes: totalMinutes })}
						{" · "}
					</>
				)}
				{isBook ? t("typeBook") : t("typeTale")}
				{" · "}
				{t("ages", { min: page.story.ageMin, max: page.story.ageMax })}
			</p>
			{/* The page's plain-text facts (seo-discovery "Story facts"): where
			    the story comes from and who vouched for this language version —
			    server-rendered, before the story text, so readers and crawlers
			    alike meet them first. */}
			{storyFacts && (
				<p className="mt-1 text-sm text-neutral-500" data-testid="story-facts">
					{storyFacts}
				</p>
			)}
			{coverUrls && (
				<CoverImage src={coverUrls.large} srcSet={coverUrls.srcSet} alt={coverUrls.alt} />
			)}
			<OtherLanguages
				lang={lang}
				versions={storyVersionPaths(page.siblings, (siblingLang) =>
					sectionPath(siblingLang, "stories"),
				)}
			/>
			{page.collections.length > 0 && (
				<p className="flex flex-wrap items-center gap-x-1 text-sm text-neutral-500">
					{t("partOf")}{" "}
					{page.collections.map((collection, index) => (
						<span key={collection.slug} className="inline-flex items-center">
							<Link
								href={`${sectionPath(lang, "collections")}/${collection.slug}`}
								className="inline-flex min-h-11 items-center underline hover:no-underline"
							>
								{collection.name}
							</Link>
							{/* The comma trails its link, so a wrap never strands it. */}
							{index < page.collections.length - 1 && ","}
						</span>
					))}
				</p>
			)}
			{page.i18n.status === "beta" && (
				<p className="mt-2 text-sm text-amber-800">{betaT("note")}</p>
			)}

			{isBook ? (
				<section aria-labelledby="episodes" className="mt-8">
					{/* The book's one primary action (refine-bedtime-ritual 3.6):
					    where tonight's reading starts, marked free when it is. */}
					{firstChapter && (
						<Link
							href={episodeHref(firstChapter.chapter.number)}
							className="inline-flex min-h-11 items-center rounded border border-neutral-900 bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
						>
							{firstChapter.isFree
								? t("startWithFirstFree", { number: firstChapter.chapter.number })
								: t("startWithFirst", { number: firstChapter.chapter.number })}
						</Link>
					)}
					<h2 id="episodes" className="mt-8 text-lg font-semibold">
						{t("episodes")}
					</h2>
					<ul className="mt-2">
						{page.chapters.map(({ chapter, i18n, isFree }, index) => (
							<EpisodeListItem
								key={chapter.id}
								href={episodeHref(chapter.number)}
								number={chapter.number}
								title={i18n.title}
								isFree={isFree}
								estMinutes={chapterMinutes[index] ?? null}
							/>
						))}
					</ul>
				</section>
			) : (
				<section className="mt-6" aria-labelledby="story-text">
					{page.chapters[0]?.audio ? (
						<Player
							assetId={page.chapters[0].audio.id}
							chapterId={page.chapters[0].chapter.id}
							chapterI18nId={page.chapters[0].i18n.id}
							title={page.i18n.title}
							storyTitle={page.i18n.title}
							label={`${t("listen")}: ${page.i18n.title}`}
							// A tale has no next episode: a natural end stops.
							nextHref={null}
							lockedNextHref={null}
							artworkUrl={coverUrls?.artwork ?? null}
							strings={await getPlayerStrings()}
							durationS={page.chapters[0].audio.durationS}
							endPresentation="goodnight"
						/>
					) : (
						<p className="mt-4 text-sm text-neutral-500">{t("audioPending")}</p>
					)}
					{/* The text's own heading (seo-discovery "Story facts"): screen
					    readers and crawlers get a landmark between the player and
					    the words; sighted readers need no extra label. */}
					<h2 id="story-text" className="sr-only">
						{t("theStory")}
					</h2>
					<div className="mt-4 max-w-prose space-y-4 text-lg leading-relaxed text-neutral-900">
						<Paragraphs md={page.chapters[0]?.i18n.textMd ?? ""} />
					</div>
				</section>
			)}

			{/* The mandatory editorial block follows the story directly; the
			    recommendations are the page's last thing (refine-bedtime-ritual
			    decision 6). */}
			<AboutBlock
				aboutMd={page.i18n.aboutMd}
				editedBy={page.i18n.editedBy}
				reviewedBy={page.i18n.reviewedBy}
				policyHref={policyHref}
				hasCover={coverUrls !== null}
				isBook={isBook}
			/>

			{page.related.length > 0 && (
				<section aria-labelledby="related-stories" className="mt-10">
					<h2
						id="related-stories"
						className="text-sm font-semibold tracking-wide text-neutral-500 uppercase"
					>
						{t("relatedStories")}
					</h2>
					<ul className="mt-3 grid gap-3 sm:grid-cols-2">
						{page.related.map((entry) => (
							<li key={entry.slug}>
								<StoryCard
									href={`${storiesBase}/${entry.slug}`}
									title={entry.title}
									summary={entry.summary}
									type={entry.type}
									ageMin={entry.ageMin}
									ageMax={entry.ageMax}
									totalMinutes={entry.totalMinutes}
									cover={listingCover(coverBase, lang, entry.slug, entry, entry.title)}
								/>
							</li>
						))}
					</ul>
				</section>
			)}
		</article>
	);
}

async function CollectionHub({ lang, slug }: { lang: Lang; slug: string }) {
	const page = await getCollectionPage(lang, slug);
	if (!page) {
		notFound();
	}
	const t = await getTranslations("story");
	const storiesBase = sectionPath(lang, "stories");
	const coverBase = await getPublicAudioBaseUrl();

	return (
		<div className="py-4">
			<Breadcrumbs
				items={[
					{ label: t("breadcrumbHome"), href: `/${lang}` },
					{ label: page.i18n.name, href: `${sectionPath(lang, "collections")}/${slug}` },
				]}
			/>
			<h1 className="mt-3 text-3xl font-semibold">{page.i18n.name}</h1>
			<section aria-label={t("inThisCollection")} className="mt-6">
				<h2 className="text-sm font-semibold tracking-wide text-neutral-500 uppercase">
					{t("inThisCollection")}
				</h2>
				{page.stories.length === 0 ? (
					<p className="mt-4 text-neutral-500">{t("collectionEmpty")}</p>
				) : (
					<ul className="mt-3 grid gap-3 sm:grid-cols-2">
						{page.stories.map((entry) => (
							<li key={entry.story.id}>
								<StoryCard
									href={`${storiesBase}/${entry.i18n.slug}`}
									title={entry.i18n.title}
									summary={entry.i18n.summary}
									type={entry.story.type}
									ageMin={entry.story.ageMin}
									ageMax={entry.story.ageMax}
									totalMinutes={entry.totalMinutes}
									cover={listingCover(
										coverBase,
										lang,
										entry.i18n.slug,
										entry.i18n,
										entry.i18n.title,
									)}
								/>
							</li>
						))}
					</ul>
				)}
			</section>
		</div>
	);
}
