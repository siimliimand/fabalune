import { notFound } from "next/navigation";
import { isLang } from "@/lib/languages";
import { getStoryPage } from "@/lib/stories";

/**
 * Design decision 4: pages are generated on first request, never at build
 * time — `next build` runs against local bindings and cannot read the
 * production database, and content is published by the pipeline, not by
 * deployments.
 */
export async function generateStaticParams() {
	return [];
}

// The default, spelled out because the whole design depends on unknown params rendering at runtime.
export const dynamicParams = true;

/** Render markdown as plain paragraphs — no markdown parser in the deps, and the spike needs none. */
function Paragraphs({ md }: { md: string }) {
	const paragraphs = md
		.split(/\n{2,}/)
		.map((paragraph) => paragraph.trim())
		.filter(Boolean);
	return (
		<>
			{paragraphs.map((paragraph) => (
				<p key={paragraph}>{paragraph}</p>
			))}
		</>
	);
}

export default async function StoryPage({
	params,
}: {
	params: Promise<{ lang: string; slug: string }>;
}) {
	const { lang, slug } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	const page = await getStoryPage(lang, slug);
	if (!page) {
		notFound();
	}
	return (
		<article>
			<h1>{page.i18n.title}</h1>
			<p>{page.i18n.summary}</p>
			<section>
				<h2>About this tale</h2>
				<Paragraphs md={page.i18n.aboutMd} />
			</section>
			{page.chapters.map(({ chapter, i18n }) => (
				<section key={chapter.number}>
					<h2>
						{chapter.number}. {i18n.title}
					</h2>
					<Paragraphs md={i18n.textMd} />
				</section>
			))}
		</article>
	);
}
