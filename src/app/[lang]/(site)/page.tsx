import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HowStoriesAreMade } from "@/components/home/HowStoriesAreMade";
import { VoiceSampleControl, type VoiceSampleStrings } from "@/components/home/VoiceSample";
import { Player } from "@/components/player/Player";
import { JsonLd } from "@/components/seo/JsonLd";
import { CoverThumb } from "@/components/story/CoverThumb";
import { StoryCard } from "@/components/story/StoryCard";
import { publicAudioUrl } from "@/lib/audio/r2-key";
import { isLang } from "@/lib/languages";
import { pagePath } from "@/lib/pages";
import { coverUrl, listingCover } from "@/lib/player/artwork";
import { getPublicAudioBaseUrl } from "@/lib/player/artwork-server";
import { getPlayerStrings } from "@/lib/player/page-strings";
import { sectionPath } from "@/lib/sections";
import { organizationNode, websiteNode } from "@/lib/seo/jsonld";
import { socialMetadata } from "@/lib/seo/page-metadata";
import { getSiteUrl } from "@/lib/seo/site-url-server";
import { getHomePage } from "@/lib/stories";

/**
 * ISR generated on first request, never at build time — `next build` runs
 * against local bindings and cannot read the production database, and content
 * is published by the pipeline, not by deployments (plan §7.2). This block is
 * spelled out on every [lang] page because the whole design depends on it.
 */
export async function generateStaticParams() {
	return [];
}

// The default, spelled out because unknown params must render at runtime.
export const dynamicParams = true;

export async function generateMetadata({
	params,
}: {
	params: Promise<{ lang: string }>;
}): Promise<Metadata> {
	const { lang } = await params;
	if (!isLang(lang)) {
		return {};
	}
	setRequestLocale(lang);
	const t = await getTranslations({ locale: lang, namespace: "home" });
	const origin = await getSiteUrl();
	return {
		title: t("metaTitle"),
		description: t("metaDescription"),
		...socialMetadata({
			origin,
			path: `/${lang}`,
			title: t("metaTitle"),
			description: t("metaDescription"),
			lang,
		}),
	};
}

/**
 * The per-language home (content-catalog "Home page"): tonight's story — the
 * deterministic daily pick from the cached home wrapper — plus the catalog
 * highlights. Draft and beta versions never reach this page: the listing
 * wrapper serves published-only.
 */
export default async function LangHomePage({ params }: { params: Promise<{ lang: string }> }) {
	const { lang } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);

	const [home, t, pt, story, origin, coverBase] = await Promise.all([
		getHomePage(lang),
		getTranslations("home"),
		getTranslations("player"),
		getTranslations("story"),
		getSiteUrl(),
		getPublicAudioBaseUrl(),
	]);
	const storiesBase = sectionPath(lang, "stories");
	const tonightHref = home.tonightsStory ? `${storiesBase}/${home.tonightsStory.i18n.slug}` : null;
	const playback = home.tonightsPlayback;
	// The voice sample (add-voice-sample task 4.3): rendered only when a live
	// row exists AND its public URL resolves — a null anywhere means no
	// control at all (the composeCoverUrl posture: never a junk URL). No
	// searchParams read: this is a statically-rendered [lang] route.
	const sampleUrl =
		home.voiceSample !== null ? publicAudioUrl(coverBase, home.voiceSample.sample.r2Key) : null;
	const sampleControl =
		home.voiceSample !== null && sampleUrl !== null
			? {
					sampleId: home.voiceSample.sample.id,
					url: sampleUrl,
					title: home.voiceSample.title,
					durationS: home.voiceSample.sample.durationS,
					strings: {
						hear: t("voiceSampleHear"),
						// t.raw, not t(): ICU-free templates the component fills in at
						// runtime (the sleepMinutes pattern — page-strings.ts).
						secondsFrom: t.raw("voiceSampleSecondsFrom") as string,
						playA11y: t.raw("voiceSamplePlayA11y") as string,
						pauseA11y: t("voiceSamplePauseA11y"),
						playingStatus: t("voiceSamplePlaying"),
						pausedStatus: t("voiceSamplePaused"),
						endedStatus: t("voiceSampleEnded"),
						// The site's ONE AI-narration wording (player namespace).
						aiNote: pt("narrationNote"),
					} satisfies VoiceSampleStrings,
				}
			: null;

	return (
		<div className="py-4">
			{/* Structured data: the site and the organization behind it
			    (add-seo-base task 2.2). */}
			<JsonLd node={websiteNode({ url: `${origin}/${lang}`, inLanguage: lang })} />
			<JsonLd
				node={organizationNode({
					url: origin,
					description: t("metaDescription"),
					logo: `${origin}/icon-512.png`,
					publishingPrinciples: `${origin}${pagePath(lang, "editorial-policy")}`,
				})}
			/>
			{/* What this site is, in one line, for a visitor who lands here
			    directly (search, podcast) and never saw the chooser
			    (content-catalog "Home page"). */}
			{/* The page's one h1 (fix-site-review-findings 1.9): the stable
			    statement of what the site offers — it never changes with the
			    night's pick, so the page keeps one descriptive heading; the
			    pick below is a secondary heading. Styled as the quiet
			    one-liner it always was. */}
			<h1
				className="mb-4 max-w-prose text-sm font-normal text-neutral-600"
				data-testid="home-tagline"
			>
				{t("tagline")}
			</h1>
			{/* The voice sample (add-voice-sample design decision 6): ONE quiet
			    line between the tagline and tonight's story — the sample comes
			    before the story without becoming a hero; with no live sample
			    (or no resolvable URL) it renders nothing at all. */}
			<VoiceSampleControl sample={sampleControl} />
			{home.tonightsStory ? (
				<section aria-labelledby="tonights-story">
					{/* A heading that carries its own weight — the STORY below it
					    is the page's dominant object, per the Overview principle
					    that only the story may be prominent. A secondary heading:
					    the h1 above is the stable description of the site. */}
					<h2 id="tonights-story" className="text-lg font-semibold">
						{t("tonightsStory")}
					</h2>
					<p className="mt-1 text-sm text-neutral-500">{t("tonightLead")}</p>
					{/* Sanctioned Warmth (DESIGN.md Named Rules): the one warm
					    surface in daylight. Duration leads the meta line —
					    "is this the right length for tonight" is the decision
					    this card exists for. */}
					<div className="tonight-card mt-3 rounded-lg border p-5 sm:flex sm:items-start sm:gap-5">
						{/* The cover (add-story-covers decision 11): above the details
						    on phones, beside them from `sm` up. Eager — it is the
						    first picture on the page. Placeholder tile when none. */}
						{/* A tap on the cover opens the story too; the title is the
						    accessible link, so this one is skipped by keyboard and
						    screen readers. */}
						<Link
							href={tonightHref ?? storiesBase}
							tabIndex={-1}
							aria-hidden="true"
							className="mb-4 block sm:mb-0 sm:w-56 sm:shrink-0"
						>
							<CoverThumb
								{...listingCover(
									coverBase,
									lang,
									home.tonightsStory.i18n.slug,
									home.tonightsStory.i18n,
									home.tonightsStory.i18n.title,
								)}
								title={home.tonightsStory.i18n.title}
								eager
							/>
						</Link>
						<div className="min-w-0 sm:flex-1">
							<h3 className="text-2xl font-semibold leading-tight tracking-tight">
								<Link
									href={tonightHref ?? storiesBase}
									className="inline-flex min-h-11 items-center hover:underline"
								>
									{home.tonightsStory.i18n.title}
								</Link>
							</h3>
							<p className="mt-2 text-sm text-neutral-600">
								{home.tonightsStory.totalMinutes !== null && (
									<>
										{story("minutesApprox", { minutes: home.tonightsStory.totalMinutes })}
										{" · "}
									</>
								)}
								{home.tonightsStory.story.type === "tale" ? story("typeTale") : story("typeBook")}
								{" · "}
								{story("ages", {
									min: home.tonightsStory.story.ageMin,
									max: home.tonightsStory.story.ageMax,
								})}
							</p>
							<p className="mt-2 text-sm text-neutral-700">{home.tonightsStory.i18n.summary}</p>
							{/* Tonight's tale plays HERE (refine-bedtime-ritual decision 1,
						    content-catalog "Tonight's story played in place"): the tap
						    is the gesture, play() runs in this document — a deep link
						    that autoplays after navigating fails on iOS Safari (C07).
						    Text first still holds: preload="none", nothing is fetched
						    before the press. Without a ready narration the card keeps
						    its link to the story page. */}
							{playback && tonightHref ? (
								<div className="mt-3">
									<Player
										assetId={playback.audio.id}
										chapterId={playback.chapterId}
										chapterI18nId={playback.chapterI18nId}
										title={home.tonightsStory.i18n.title}
										storyTitle={home.tonightsStory.i18n.title}
										label={`${story("listen")}: ${home.tonightsStory.i18n.title}`}
										nextHref={null}
										lockedNextHref={null}
										artworkUrl={coverUrl(
											coverBase,
											lang,
											home.tonightsStory.i18n.slug,
											home.tonightsStory.i18n.coverVersion,
										)}
										strings={await getPlayerStrings()}
										durationS={playback.audio.durationS}
										endPresentation="goodnight"
									/>
								</div>
							) : (
								tonightHref && (
									<Link
										href={tonightHref}
										className="mt-4 inline-flex min-h-11 items-center rounded border border-neutral-900 bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
									>
										{t("listen")}
									</Link>
								)
							)}
						</div>
					</div>
				</section>
			) : (
				<p className="my-8 text-neutral-500">{t("empty")}</p>
			)}

			{home.highlights.length > 0 && (
				<section aria-labelledby="highlights" className="mt-10">
					<div className="flex items-center justify-between">
						<h2
							id="highlights"
							className="text-sm font-semibold tracking-wide text-neutral-500 uppercase"
						>
							{t("highlights")}
						</h2>
						<Link
							href={storiesBase}
							className="inline-flex min-h-11 items-center text-sm underline hover:no-underline"
						>
							{t("browseAll")}
						</Link>
					</div>
					<ul className="card-grid mt-3 grid gap-3 sm:grid-cols-2">
						{home.highlights.map((entry) => (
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
				</section>
			)}

			{/* "How a story is made" in this language, after the highlights (or
			    the empty state) — tonight's story above stays the first story on
			    the page (content-catalog "How a story is made on the home page"). */}
			<HowStoriesAreMade lang={lang} />
		</div>
	);
}
