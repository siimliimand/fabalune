import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LegalArticle, type LegalDoc } from "@/components/legal/LegalArticle";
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
	const t = await getTranslations({ locale: lang, namespace: "privacy" });
	const origin = await getSiteUrl();
	const description = (t.raw("paragraphs") as string[])[0] ?? t("title");
	return {
		title: `${t("title")} — Fabaluna`,
		description,
		...socialMetadata({
			origin,
			path: pagePath(lang, "privacy"),
			versions: pageLanguagePaths("privacy", ENABLED_LANGUAGES),
			title: `${t("title")} — Fabaluna`,
			description,
			lang,
		}),
	};
}

/**
 * The privacy policy page (add-legal-pages): the plain-language statement of
 * the platform's privacy-security rules — what is collected, what is never
 * done with it, the EU data location, and both routes to exercise rights.
 * Copy comes from the message file.
 */
export default async function PrivacyPage({ params }: { params: Promise<{ lang: string }> }) {
	const { lang } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);
	const t = await getTranslations("privacy");
	const doc: LegalDoc = {
		title: t("title"),
		updated: t("updated"),
		paragraphs: t.raw("paragraphs") as string[],
		sections: t.raw("sections") as LegalDoc["sections"],
	};
	return <LegalArticle doc={doc} />;
}
