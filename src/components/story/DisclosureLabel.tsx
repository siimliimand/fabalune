import Link from "next/link";
import { getTranslations } from "next-intl/server";

/**
 * The editorial disclosure of a story version: the AI-narration line (EU AI
 * Act Art. 50 — mandatory everywhere audio plays), the named human editor
 * of the "about this tale" block (editorial-format "About this tale block";
 * add-pipeline-cli records it in `story_i18n.edited_by`), and the reviewer
 * line when a native review has signed off, linking to the editorial policy
 * (AGENTS.md editorial rules).
 */
export async function DisclosureLabel({
	editedBy,
	reviewedBy,
	policyHref,
}: {
	editedBy: string | null;
	reviewedBy: string | null;
	policyHref: string;
}) {
	const t = await getTranslations("disclosure");
	return (
		<p className="mt-2 text-xs text-neutral-500">
			{t("aiNote")}
			{editedBy && (
				<>
					{" · "}
					{t("editedBy", { name: editedBy })}
				</>
			)}
			{reviewedBy && (
				<>
					{" · "}
					{t("reviewedBy", { name: reviewedBy })}
				</>
			)}
			{" · "}
			<Link href={policyHref} className="underline hover:no-underline">
				{t("policyLink")}
			</Link>
		</p>
	);
}
