import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { BedtimeToggle } from "@/components/player/BedtimeToggle";
import { Player } from "@/components/player/Player";
import { AboutBlock } from "@/components/story/AboutBlock";
import { BetaLabel } from "@/components/story/BetaLabel";
import { Breadcrumbs } from "@/components/story/Breadcrumbs";
import { EpisodeListItem } from "@/components/story/EpisodeListItem";
import { Paragraphs } from "@/components/story/Paragraphs";
import { StoryCard } from "@/components/story/StoryCard";
import type { Lang } from "@/lib/languages";
import { isLang } from "@/lib/languages";
import { coverUrl } from "@/lib/player/artwork";
import { getPublicAudioBaseUrl } from "@/lib/player/artwork-server";
import { getBedtimeStrings, getPlayerStrings } from "@/lib/player/page-strings";
import { resolveSection, sectionPath } from "@/lib/sections";
import { getCollectionPage, getStoryPage } from "@/lib/stories";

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
		const metadata: Metadata = {
			title: page.i18n.seoTitle ?? page.i18n.title,
			description: page.i18n.seoDesc ?? page.i18n.summary,
		};
		if (page.i18n.status === "beta") {
			// Localization spec "Beta versions": noindex + visible label.
			metadata.robots = { index: false, follow: false };
		}
		return metadata;
	}
	if (resolved === "collections") {
		const page = await getCollectionPage(lang, slug);
		if (!page) {
			return {};
		}
		return { title: `${page.i18n.name} — Fabaluna`, description: page.i18n.name };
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
	const isBook = page.story.type === "book";
	const policyHref = `/${lang}/editorial-policy`;

	const breadcrumbs = [
		{ label: t("breadcrumbHome"), href: `/${lang}` },
		{ label: t("breadcrumbStories"), href: storiesBase },
		{ label: page.i18n.title, href: `${storiesBase}/${slug}` },
	];

	const episodeHref = (number: number) => `${storiesBase}/${slug}/${number}`;

	return (
		<article className="py-4">
			<Breadcrumbs items={breadcrumbs} />
			<h1 className="mt-3 text-3xl font-semibold">
				{page.i18n.title} {page.i18n.status === "beta" && <BetaLabel />}
			</h1>
			<p className="mt-2 text-neutral-600">{page.i18n.summary}</p>
			<p className="mt-2 text-sm text-neutral-500">
				{isBook ? t("typeBook") : t("typeTale")}
				{" · "}
				{t("ages", { min: page.story.ageMin, max: page.story.ageMax })}
			</p>
			{page.i18n.status === "beta" && (
				<p className="mt-2 text-sm text-amber-800">{betaT("note")}</p>
			)}

			{isBook ? (
				<section aria-labelledby="episodes" className="mt-8">
					<h2 id="episodes" className="text-lg font-semibold">
						{t("episodes")}
					</h2>
					<ul className="mt-2">
						{page.chapters.map(({ chapter, i18n, isFree }) => (
							<EpisodeListItem
								key={chapter.id}
								href={episodeHref(chapter.number)}
								number={chapter.number}
								title={i18n.title}
								isFree={isFree}
								estMinutes={i18n.estMinutes}
							/>
						))}
					</ul>
				</section>
			) : (
				<section className="mt-6" aria-label={t("readAloud")}>
					{page.chapters[0]?.audio ? (
						<>
							<Player
								assetId={page.chapters[0].audio.id}
								chapterId={page.chapters[0].chapter.id}
								title={page.i18n.title}
								storyTitle={page.i18n.title}
								label={`${t("listen")}: ${page.i18n.title}`}
								// A tale has no next episode: a natural end stops.
								nextHref={null}
								artworkUrl={coverUrl(await getPublicAudioBaseUrl(), lang, slug)}
								strings={await getPlayerStrings()}
							/>
							<div className="mb-4">
								<BedtimeToggle strings={await getBedtimeStrings()} />
							</div>
						</>
					) : (
						<p className="mt-4 text-sm text-neutral-500">{t("audioPending")}</p>
					)}
					<div className="mt-4 space-y-4 text-lg leading-relaxed text-neutral-900">
						<Paragraphs md={page.chapters[0]?.i18n.textMd ?? ""} />
					</div>
				</section>
			)}

			<AboutBlock
				aboutMd={page.i18n.aboutMd}
				reviewedBy={page.i18n.reviewedBy}
				policyHref={policyHref}
			/>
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

	return (
		<div className="py-4">
			<Breadcrumbs
				items={[
					{ label: t("breadcrumbHome"), href: `/${lang}` },
					{ label: page.i18n.name, href: `/${lang}/collections/${slug}` },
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
								/>
							</li>
						))}
					</ul>
				)}
			</section>
		</div>
	);
}
