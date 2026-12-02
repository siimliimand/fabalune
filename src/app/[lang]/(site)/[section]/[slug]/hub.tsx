import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/seo/JsonLd";
import { Breadcrumbs } from "@/components/story/Breadcrumbs";
import { StoryCard } from "@/components/story/StoryCard";
import { HUBS, type HubDef, hubBySlug, hubPath, MIN_INDEXABLE_HUB_STORIES } from "@/lib/hubs";
import type { Lang } from "@/lib/languages";
import { listingCover } from "@/lib/player/artwork";
import { getPublicAudioBaseUrl } from "@/lib/player/artwork-server";
import { sectionPath } from "@/lib/sections";
import { breadcrumbNode, itemListNode } from "@/lib/seo/jsonld";
import { socialMetadata } from "@/lib/seo/page-metadata";
import { getSiteUrl } from "@/lib/seo/site-url-server";
import { getHubStories } from "@/lib/stories";

/**
 * The computed length and age hubs (`/{lang}/browse/{hub}`, content-catalog
 * "Length and age hubs"): a human-written introduction, the matching
 * published stories and ItemList data. A hub with fewer than three stories
 * renders (so a link never 404s) but is noindex and absent from the sitemap.
 */

export async function hubMetadata(lang: Lang, slug: string): Promise<Metadata> {
	const hub = hubBySlug(lang, slug);
	if (!hub) {
		return {};
	}
	const [t, origin, stories] = await Promise.all([
		getTranslations({ locale: lang, namespace: "hubs" }),
		getSiteUrl(),
		getHubStories(lang, hub),
	]);
	const title = `${t(`items.${hub.key}.title`)} — Fabaluna`;
	const description = t(`items.${hub.key}.description`);
	const metadata: Metadata = {
		title,
		description,
		...socialMetadata({
			origin,
			path: hubPath(lang, hub),
			title,
			description,
			lang,
			// Hub slugs differ per language and a sibling may be thin: list only
			// this page, so the cluster never points at an unindexed address.
			versions: [{ lang, path: hubPath(lang, hub) }],
		}),
	};
	if (stories.length < MIN_INDEXABLE_HUB_STORIES) {
		metadata.robots = { index: false, follow: true };
	}
	return metadata;
}

export async function HubView({ lang, slug }: { lang: Lang; slug: string }) {
	const hub = hubBySlug(lang, slug);
	if (!hub) {
		notFound();
	}
	const [t, story, origin, coverBase, entries] = await Promise.all([
		getTranslations({ locale: lang, namespace: "hubs" }),
		getTranslations({ locale: lang, namespace: "story" }),
		getSiteUrl(),
		getPublicAudioBaseUrl(),
		getHubStories(lang, hub),
	]);
	const storiesBase = sectionPath(lang, "stories");
	const title = t(`items.${hub.key}.title`);
	const breadcrumbs = [
		{ label: story("breadcrumbHome"), href: `/${lang}` },
		{ label: story("breadcrumbStories"), href: storiesBase },
		{ label: title, href: hubPath(lang, hub) },
	];
	return (
		<div className="py-4">
			<JsonLd node={breadcrumbNode(origin, breadcrumbs)} />
			{entries.length > 0 && (
				<JsonLd
					node={itemListNode(
						origin,
						entries.map((entry) => ({
							name: entry.i18n.title,
							href: `${storiesBase}/${entry.i18n.slug}`,
						})),
					)}
				/>
			)}
			<Breadcrumbs items={breadcrumbs} />
			<h1 className="mt-3 text-3xl font-semibold">{title}</h1>
			<p className="mt-2 max-w-prose text-neutral-600">{t(`items.${hub.key}.intro`)}</p>
			{entries.length === 0 ? (
				<p className="mt-6 text-neutral-500">{t("empty")}</p>
			) : (
				<ul className="mt-6 grid gap-3 sm:grid-cols-2">
					{entries.map((entry) => (
						<li key={entry.story.id}>
							<StoryCard
								href={`${storiesBase}/${entry.i18n.slug}`}
								title={entry.i18n.title}
								summary={entry.i18n.summary}
								type={entry.story.type}
								ageMin={entry.story.ageMin}
								ageMax={entry.story.ageMax}
								totalMinutes={entry.totalMinutes}
								cover={listingCover(coverBase, lang, entry.i18n.slug, entry.i18n, entry.i18n.title)}
							/>
						</li>
					))}
				</ul>
			)}
			<HubLinks lang={lang} current={hub} />
		</div>
	);
}

/** The sibling hubs, as a quiet link list (also used on the catalog page). */
export async function HubLinks({ lang, current }: { lang: Lang; current?: HubDef }) {
	const t = await getTranslations({ locale: lang, namespace: "hubs" });
	const groups: Array<{ kind: HubDef["kind"]; label: string }> = [
		{ kind: "length", label: t("byLength") },
		{ kind: "age", label: t("byAge") },
	];
	return (
		<nav aria-label={t("browseBy")} className="mt-10">
			<h2 className="text-sm font-semibold tracking-wide text-neutral-500 uppercase">
				{t("browseBy")}
			</h2>
			{groups.map((group) => (
				<div key={group.kind} className="mt-2">
					<p className="text-sm text-neutral-500">{group.label}</p>
					<ul className="flex flex-wrap gap-x-4">
						{HUBS.filter((hub) => hub.kind === group.kind).map((hub) => (
							<li key={hub.key}>
								{hub.key === current?.key ? (
									<span
										aria-current="page"
										className="inline-flex min-h-11 items-center text-sm font-medium"
									>
										{t(`items.${hub.key}.label`)}
									</span>
								) : (
									<Link
										href={hubPath(lang, hub)}
										className="inline-flex min-h-11 items-center text-sm underline hover:no-underline"
									>
										{t(`items.${hub.key}.label`)}
									</Link>
								)}
							</li>
						))}
					</ul>
				</div>
			))}
		</nav>
	);
}
