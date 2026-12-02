import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CatalogBrowser, type CatalogBrowserStrings } from "@/components/story/catalog-browser";
import { catalogLeadKey, presentStoryTypes } from "@/lib/catalog-filters";
import { isLang } from "@/lib/languages";
import { LENGTH_BUCKET_THRESHOLDS } from "@/lib/length-buckets";
import { listingCover } from "@/lib/player/artwork";
import { getPublicAudioBaseUrl } from "@/lib/player/artwork-server";
import { resolveSection, sectionPath } from "@/lib/sections";
import { sectionLanguagePaths, socialMetadata } from "@/lib/seo/page-metadata";
import { getSiteUrl } from "@/lib/seo/site-url-server";
import { getCatalogPage } from "@/lib/stories";
import { HubLinks } from "./[slug]/hub";

export async function generateStaticParams() {
	return [];
}

export const dynamicParams = true;

export async function generateMetadata({
	params,
}: {
	params: Promise<{ lang: string; section: string }>;
}): Promise<Metadata> {
	const { lang, section } = await params;
	if (!isLang(lang) || resolveSection(lang, section) !== "stories") {
		return {};
	}
	setRequestLocale(lang);
	const t = await getTranslations({ locale: lang, namespace: "catalog" });
	const origin = await getSiteUrl();
	// A fixed 120–155 character description naming what a parent looks for:
	// fairy tales, listening time, ages, AI-voice narration (task 3.8).
	const lead = t("metaDescription");
	return {
		title: `${t("title")} — Fabaluna`,
		description: lead,
		...socialMetadata({
			origin,
			path: sectionPath(lang, "stories"),
			title: `${t("title")} — Fabaluna`,
			description: lead,
			lang,
			// Each language's own section word (/de/geschichten ↔ /en/stories).
			versions: sectionLanguagePaths("stories"),
		}),
	};
}

/**
 * The catalog (content-catalog "Catalog browsing") — served at the stories
 * section word of the language (decision E). The full published list of the
 * language is server-rendered into the initial HTML (seo-discovery forbids
 * content that depends on scripts); the CatalogBrowser client component adds
 * the filters over that payload without a network call. Any other section
 * word 404s — including `collections`, whose index page is not in scope
 * (design decision 2's route table has no row for it).
 */
export default async function SectionPage({
	params,
}: {
	params: Promise<{ lang: string; section: string }>;
}) {
	const { lang, section } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);
	if (resolveSection(lang, section) !== "stories") {
		notFound();
	}

	const [page, t, storyT, coverBase] = await Promise.all([
		getCatalogPage(lang),
		getTranslations("catalog"),
		getTranslations("story"),
		getPublicAudioBaseUrl(),
	]);

	// The client component's payload: plain, serializable, filter-shaped.
	const stories = page.entries.map((entry) => ({
		slug: entry.i18n.slug,
		title: entry.i18n.title,
		summary: entry.i18n.summary,
		type: entry.story.type,
		ageMin: entry.story.ageMin,
		ageMax: entry.story.ageMax,
		totalMinutes: entry.totalMinutes,
		collections: entry.collections,
		...(({ src, alt }) => ({ coverSrc: src, coverAlt: alt }))(
			listingCover(coverBase, lang, entry.i18n.slug, entry.i18n, entry.i18n.title),
		),
	}));
	const collections = page.collections.map((collection) => ({
		slug: collection.i18n.slug,
		name: collection.i18n.name,
	}));

	const strings: CatalogBrowserStrings = {
		legend: t("filters.legend"),
		clear: t("filters.clear"),
		filterToggle: t("filters.toggle"),
		// Template filled in by the browser (t.raw keeps "{count}").
		filterToggleActive: t.raw("filters.toggleActive") as string,
		typeLabel: t("filters.type.label"),
		typeAll: t("filters.type.all"),
		typeTale: t("filters.type.tale"),
		typeBook: t("filters.type.book"),
		collectionLabel: t("filters.collection.label"),
		collectionAll: t("filters.collection.all"),
		ageLabel: t("filters.age.label"),
		ageAny: t("filters.age.any"),
		ageFrom: t("filters.age.from"),
		ageTo: t("filters.age.to"),
		lengthLabel: t("filters.length.label"),
		lengthAll: t("filters.length.all"),
		lengthShort: t("filters.length.short", { max: LENGTH_BUCKET_THRESHOLDS.shortMaxMinutes }),
		lengthMedium: t("filters.length.medium", {
			min: LENGTH_BUCKET_THRESHOLDS.shortMaxMinutes,
			max: LENGTH_BUCKET_THRESHOLDS.mediumMaxMinutes,
		}),
		lengthLong: t("filters.length.long", { min: LENGTH_BUCKET_THRESHOLDS.mediumMaxMinutes }),
		emptyClear: t("emptyClear"),
		resultNone: t("countNone"),
		resultOne: t("countOne"),
		resultMany: t("countMany", { count: "{count}" }),
		empty: t("empty"),
		storyTypeTale: storyT("typeTale"),
		storyTypeBook: storyT("typeBook"),
		storyAges: storyT("ages", { min: "{min}", max: "{max}" }),
		storyMinutes: storyT("minutesApprox", { minutes: "{minutes}" }),
	};

	return (
		<div className="py-4">
			<h1 className="text-2xl font-semibold">{t("title")}</h1>
			<p className="mt-1 text-sm text-neutral-500">
				{t(catalogLeadKey(presentStoryTypes(stories)))}
			</p>
			<CatalogBrowser
				stories={stories}
				collections={collections}
				strings={strings}
				storyBasePath={sectionPath(lang, "stories")}
			/>
			<HubLinks lang={lang} />
		</div>
	);
}
