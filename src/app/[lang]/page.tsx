import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { JsonLd } from "@/components/seo/JsonLd";
import { StoryCard } from "@/components/story/StoryCard";
import { isLang } from "@/lib/languages";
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

	const [home, t, origin] = await Promise.all([
		getHomePage(lang),
		getTranslations("home"),
		getSiteUrl(),
	]);
	const storiesBase = sectionPath(lang, "stories");

	return (
		<div className="py-4">
			{/* Structured data: the site and the organization behind it
			    (add-seo-base task 2.2). */}
			<JsonLd node={websiteNode({ url: `${origin}/${lang}`, inLanguage: lang })} />
			<JsonLd node={organizationNode({ url: origin, description: t("metaDescription") })} />
			{home.tonightsStory ? (
				<section aria-labelledby="tonights-story">
					<h2
						id="tonights-story"
						className="text-sm font-semibold tracking-wide text-neutral-500 uppercase"
					>
						{t("tonightsStory")}
					</h2>
					<p className="mt-1 text-sm text-neutral-500">{t("tonightLead")}</p>
					<div className="mt-3">
						<StoryCard
							href={`${storiesBase}/${home.tonightsStory.i18n.slug}`}
							title={home.tonightsStory.i18n.title}
							summary={home.tonightsStory.i18n.summary}
							type={home.tonightsStory.story.type}
							ageMin={home.tonightsStory.story.ageMin}
							ageMax={home.tonightsStory.story.ageMax}
							totalMinutes={home.tonightsStory.totalMinutes}
						/>
					</div>
				</section>
			) : (
				<p className="my-8 text-neutral-500">{t("empty")}</p>
			)}

			{home.highlights.length > 0 && (
				<section aria-labelledby="highlights" className="mt-10">
					<div className="flex items-baseline justify-between">
						<h2
							id="highlights"
							className="text-sm font-semibold tracking-wide text-neutral-500 uppercase"
						>
							{t("highlights")}
						</h2>
						<Link href={storiesBase} className="text-sm underline hover:no-underline">
							{t("browseAll")}
						</Link>
					</div>
					<ul className="mt-3 grid gap-3 sm:grid-cols-2">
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
								/>
							</li>
						))}
					</ul>
				</section>
			)}
		</div>
	);
}
