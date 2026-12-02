/**
 * Shared renderer for the four legal pages (add-legal-pages design decision
 * 2): one title + intro paragraph flow, then labelled sections. The imprint
 * adds the operator block (design decision 3: the legal identity lives in
 * exactly one place — the imprint page — and other legal pages link to it).
 *
 * Pure server component; the data shape mirrors the message namespaces
 * (`terms`, `privacy`, `refund`, `imprint` in src/messages/en.json), so a
 * future translation adds a locale file without touching this component.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import type { Lang } from "@/lib/languages";
import { pagePath, STATIC_PAGES } from "@/lib/pages";

export type LegalSection = { heading: string; paragraphs: string[] };

/** The shape every legal namespace shares. */
export type LegalDoc = {
	title: string;
	updated: string;
	paragraphs: string[];
	sections: LegalSection[];
};

/** The imprint's operator block: labelled fields, placeholders bracketed. */
export type OperatorBlock = { heading: string; fields: Array<{ label: string; value: string }> };

const PAGE_LINK = /\[([^\]]+)\]\(page:([a-z-]+)\)/g;

/**
 * Renders a paragraph, turning `[text](page:refund)` into a localized link to
 * that static page (needs `lang`; without it the link text stays plain).
 */
function Inline({ text, lang }: { text: string; lang?: Lang }) {
	const parts: ReactNode[] = [];
	let last = 0;
	for (const match of text.matchAll(PAGE_LINK)) {
		const [whole, label, key] = match;
		if (match.index > last) {
			parts.push(text.slice(last, match.index));
		}
		const page = (STATIC_PAGES as readonly string[]).includes(key ?? "") ? key : null;
		parts.push(
			lang && page ? (
				<Link
					key={match.index}
					href={pagePath(lang, page as (typeof STATIC_PAGES)[number])}
					className="underline"
				>
					{label}
				</Link>
			) : (
				label
			),
		);
		last = match.index + (whole?.length ?? 0);
	}
	parts.push(text.slice(last));
	return <>{parts}</>;
}

export function LegalArticle({
	doc,
	afterIntro,
	lang,
}: {
	doc: LegalDoc;
	afterIntro?: ReactNode;
	lang?: Lang;
}) {
	return (
		<article className="py-4">
			<h1 className="text-3xl font-semibold">{doc.title}</h1>
			<p className="mt-1 text-xs text-neutral-500">{doc.updated}</p>
			<div className="mt-4 space-y-4 text-neutral-700">
				{doc.paragraphs.map((paragraph) => (
					<p key={paragraph.slice(0, 32)}>
						<Inline text={paragraph} lang={lang} />
					</p>
				))}
			</div>
			{afterIntro}
			<div className="mt-6 space-y-6 text-neutral-700">
				{doc.sections.map((section) => (
					<section key={section.heading}>
						<h2 className="text-xl font-semibold text-neutral-900">{section.heading}</h2>
						<div className="mt-2 space-y-3">
							{section.paragraphs.map((paragraph) => (
								<p key={paragraph.slice(0, 32)}>
									<Inline text={paragraph} lang={lang} />
								</p>
							))}
						</div>
					</section>
				))}
			</div>
		</article>
	);
}

/** The operator block: a labelled field list, styled like a compact impressum. */
export function OperatorCard({ block }: { block: OperatorBlock }) {
	return (
		<section className="mt-6 rounded-lg border border-neutral-200 p-4">
			<h2 className="text-xl font-semibold text-neutral-900">{block.heading}</h2>
			<dl className="mt-2 grid grid-cols-[10rem_1fr] gap-x-3 gap-y-2 text-neutral-700">
				{block.fields.map((field) => (
					<div key={field.label} className="contents">
						<dt className="text-xs font-medium text-neutral-500">{field.label}</dt>
						<dd className="text-sm">{field.value}</dd>
					</div>
				))}
			</dl>
		</section>
	);
}
