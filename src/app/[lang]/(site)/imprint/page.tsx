import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
	LegalArticle,
	type LegalDoc,
	type OperatorBlock,
	OperatorCard,
} from "@/components/legal/LegalArticle";
import { ENABLED_LANGUAGES, isLang } from "@/lib/languages";
import { pageLanguagePaths, pagePath } from "@/lib/pages";
import { socialMetadata } from "@/lib/seo/page-metadata";
import { getSiteUrl } from "@/lib/seo/site-url-server";

export async function generateStaticParams() {
	return [];
}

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
	const t = await getTranslations({ locale: lang, namespace: "imprint" });
	const origin = await getSiteUrl();
	const description = (t.raw("paragraphs") as string[])[0] ?? t("title");
	return {
		title: `${t("title")} — Fabaluna`,
		description,
		...socialMetadata({
			origin,
			path: pagePath(lang, "imprint"),
			versions: pageLanguagePaths("imprint", ENABLED_LANGUAGES),
			title: `${t("title")} — Fabaluna`,
			description,
			lang,
		}),
	};
}

/**
 * The imprint page (add-legal-pages): the operator block — the ONE place a
 * legal identity is stated (design decision 3) — plus the contact section.
 * Unsupplied fields render as visibly bracketed placeholders (design
 * decision 4). OWNER STEP before the Paddle live application and before
 * indexing opens: replace every bracketed value in the `imprint` namespace
 * of src/messages/en.json (and the intro note) with the registered details.
 */
export default async function ImprintPage({ params }: { params: Promise<{ lang: string }> }) {
	const { lang } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);
	const t = await getTranslations("imprint");
	const doc: LegalDoc = {
		title: t("title"),
		updated: t("updated"),
		paragraphs: t.raw("paragraphs") as string[],
		sections: t.raw("sections") as LegalDoc["sections"],
	};
	const operator = t.raw("operator") as OperatorBlock;
	return <LegalArticle doc={doc} afterIntro={<OperatorCard block={operator} />} />;
}
