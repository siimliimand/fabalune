import Link from "next/link";
import { getTranslations } from "next-intl/server";

/**
 * The editorial disclosure of a story version: the AI-narration line (EU AI
 * Act Art. 50 — mandatory everywhere audio plays) and the human editor's
 * name, linking to the editorial policy (AGENTS.md editorial rules).
 */
export async function DisclosureLabel({
	reviewedBy,
	policyHref,
}: {
	reviewedBy: string | null;
	policyHref: string;
}) {
	const t = await getTranslations("disclosure");
	return (
		<p className="mt-2 text-xs text-neutral-500">
			{t("aiNote")}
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
