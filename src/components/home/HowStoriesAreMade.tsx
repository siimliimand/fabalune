import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { pagePath } from "@/lib/pages";

/**
 * "How a story is made" (content-catalog, refine-chooser-front-door): the
 * four steps from public-domain source to AI-narrated audio, one concrete
 * example that a published "about this tale" block backs up, and the link
 * to the editorial policy — which states every claim this section makes.
 * All text and hairlines (DESIGN.md "How a Story Is Made"), so the bedtime
 * remap applies with no new colours.
 *
 * The locale is pinned by the caller (`lang`), the same pattern as the
 * chooser's per-language leads: no request-scoped API is touched, so the
 * chooser stays fully static.
 */
export async function HowStoriesAreMade({ lang }: { lang: string }) {
	const t = await getTranslations({ locale: lang, namespace: "howMade" });
	const steps = [
		{ name: t("original.name"), text: t("original.text") },
		{ name: t("retold.name"), text: t("retold.text") },
		{ name: t("reviewed.name"), text: t("reviewed.text") },
		{ name: t("narrated.name"), text: t("narrated.text") },
	];
	return (
		<section aria-labelledby="how-made-heading" className="mt-10">
			<h2
				id="how-made-heading"
				className="text-sm font-semibold tracking-wide text-neutral-500 uppercase"
			>
				{t("title")}
			</h2>
			<ol className="mt-3 space-y-3">
				{steps.map((step) => (
					<li key={step.name}>
						<p className="font-semibold">{step.name}</p>
						<p className="mt-0.5 text-neutral-700">{step.text}</p>
					</li>
				))}
			</ol>
			{/* The concrete example (content-catalog "The example is backed by a
			    published tale"): one tale, original vs. ours. Paper Tint panel,
			    hairline border — a quiet lift, never a colour. */}
			<aside className="mt-4 rounded-lg border border-neutral-200 bg-neutral-100 p-4">
				<p className="font-semibold">{t("exampleTitle")}</p>
				<p className="mt-1 text-sm text-neutral-700">{t("exampleOriginal")}</p>
				<p className="mt-1 text-sm text-neutral-700">{t("exampleOurs")}</p>
			</aside>
			<p className="mt-4">
				<Link
					href={pagePath(lang, "editorial-policy")}
					className="inline-flex min-h-11 items-center text-sm underline transition-colors hover:no-underline"
				>
					{t("link")}
				</Link>
			</p>
		</section>
	);
}
