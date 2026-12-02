import { getTranslations } from "next-intl/server";
import { DisclosureLabel } from "./DisclosureLabel";
import { Paragraphs } from "./Paragraphs";

/**
 * The human-edited "about this tale" block (AGENTS.md editorial rule: every
 * page carries one) with the story's disclosure underneath.
 */
export async function AboutBlock({
	aboutMd,
	editedBy,
	reviewedBy,
	policyHref,
	hasCover = false,
	isBook = false,
}: {
	aboutMd: string;
	editedBy: string | null;
	reviewedBy: string | null;
	policyHref: string;
	hasCover?: boolean;
	/** Book pages say "About this book" instead of "About this tale". */
	isBook?: boolean;
}) {
	const t = await getTranslations("disclosure");
	return (
		<section className="my-8 border-t border-neutral-200 pt-6">
			<h2 className="text-lg font-semibold">{t(isBook ? "titleBook" : "title")}</h2>
			<div className="mt-2 max-w-prose space-y-3 text-neutral-700">
				<Paragraphs md={aboutMd} />
			</div>
			<DisclosureLabel
				editedBy={editedBy}
				reviewedBy={reviewedBy}
				policyHref={policyHref}
				hasCover={hasCover}
			/>
		</section>
	);
}
