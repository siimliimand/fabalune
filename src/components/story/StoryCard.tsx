import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CoverThumb } from "./CoverThumb";

/** Props of one catalog/home card (primitives only — pages map the rows). */
export type StoryCardProps = {
	href: string;
	title: string;
	summary: string;
	type: string;
	ageMin: number;
	ageMax: number;
	totalMinutes: number | null;
	/** The 512 cover URL (null → placeholder tile) and its alt text (add-story-covers decision 11). */
	cover: { src: string | null; alt: string };
};

/**
 * A linked story card for the catalog list and the home highlights. Shows
 * the type word, the recommended age range (content-catalog "Age guidance":
 * displayed on the page) and the estimated listening length when known.
 */
export async function StoryCard({
	href,
	title,
	summary,
	type,
	ageMin,
	ageMax,
	totalMinutes,
	cover,
}: StoryCardProps) {
	const t = await getTranslations("story");
	const isTale = type === "tale";
	return (
		<article className="relative rounded-lg border border-neutral-200 p-4 transition-colors hover:border-neutral-400">
			<CoverThumb src={cover.src} alt={cover.alt} title={title} className="mb-3" />
			<h3 className="font-semibold">
				<Link href={href} className="hover:underline after:absolute after:inset-0 after:rounded-lg">
					{title}
				</Link>
			</h3>
			<p className="mt-1 text-sm text-neutral-500">
				{/* Length leads, as on the story page and the tonight card:
				    one order everywhere (2026-12-02 critique). */}
				{totalMinutes !== null && (
					<>
						{t("minutesApprox", { minutes: totalMinutes })}
						{" · "}
					</>
				)}
				{isTale ? t("typeTale") : t("typeBook")}
				{" · "}
				{t("ages", { min: ageMin, max: ageMax })}
			</p>
			<p className="mt-2 text-sm text-neutral-700">{summary}</p>
		</article>
	);
}
