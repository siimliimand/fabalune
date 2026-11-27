import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isLang } from "@/lib/languages";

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
	const t = await getTranslations({ locale: lang, namespace: "about" });
	return { title: `${t("title")} — Fabaluna` };
}

/**
 * The literal About page (design decision 2's route table): static segments
 * resolve before the dynamic [section], and the section validator rejects
 * "about", so this address is unambiguous. Copy comes from the message file
 * (placeholder until the owner supplies final text — the change's Open
 * Questions note).
 */
export default async function AboutPage({ params }: { params: Promise<{ lang: string }> }) {
	const { lang } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);
	const t = await getTranslations("about");
	const paragraphs = t.raw("paragraphs") as string[];
	return (
		<article className="py-4">
			<h1 className="text-3xl font-semibold">{t("title")}</h1>
			<div className="mt-4 space-y-4 text-neutral-700">
				{paragraphs.map((paragraph) => (
					<p key={paragraph.slice(0, 32)}>{paragraph}</p>
				))}
			</div>
		</article>
	);
}
