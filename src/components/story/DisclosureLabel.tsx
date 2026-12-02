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
	hasCover = false,
}: {
	editedBy: string | null;
	reviewedBy: string | null;
	policyHref: string;
	/** The page shows a cover: add the AI-illustration clause (add-story-covers 5.5). */
	hasCover?: boolean;
}) {
	const t = await getTranslations("disclosure");
	const sameReviewer = editedBy !== null && reviewedBy !== null && editedBy === reviewedBy;
	// PRODUCT.md's binding wording (refine-bedtime-ritual decision 8):
	// "Public-domain classic, retold with AI and edited by ⟨name⟩. Narrated by
	// AI voices." Without an editor (beta versions only) the edit clause
	// drops; the reviewer line and the policy link follow.
	return (
		<p className="mt-2 text-xs text-neutral-500" data-testid="disclosure">
			{/* One person edited AND signed off (the owner's choice, 2026-12-02):
			    one clause names them once, keeping both facts visible. Different
			    people keep the separate "Reviewed by" clause. */}
			{editedBy
				? t(sameReviewer ? "retoldEditedReviewedBy" : "retoldEditedBy", { name: editedBy })
				: t("retold")}{" "}
			{t("narrated")}
			{hasCover && ` ${t("illustration")}`}
			{reviewedBy && !sameReviewer && (
				<>
					{" · "}
					{t("reviewedBy", { name: reviewedBy })}
				</>
			)}
			<Link
				href={policyHref}
				className="flex min-h-11 w-fit items-center underline hover:no-underline"
			>
				{t("policyLink")}
			</Link>
		</p>
	);
}
