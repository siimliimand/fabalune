import Link from "next/link";
import { getTranslations } from "next-intl/server";

/**
 * One row of a book's episode list (content-catalog "Story addresses": the
 * overview lists every published episode in order, each marked free or paid).
 */
export async function EpisodeListItem({
	href,
	number,
	title,
	isFree,
	estMinutes,
}: {
	href: string;
	number: number;
	title: string;
	isFree: boolean;
	estMinutes: number | null;
}) {
	const t = await getTranslations("story");
	return (
		<li className="relative flex min-h-11 items-center justify-between gap-3 border-b border-neutral-200 py-2 last:border-b-0">
			<span>
				<Link
					href={href}
					className="font-medium hover:underline after:absolute after:inset-0 after:content-['']"
				>
					{number}. {title}
				</Link>
				{estMinutes !== null && (
					<span className="ml-2 text-xs text-neutral-500">
						{t("minutesApprox", { minutes: estMinutes })}
					</span>
				)}
			</span>
			<span
				className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${
					isFree ? "bg-green-100 text-green-900" : "bg-neutral-200 text-neutral-700"
				}`}
			>
				{isFree ? t("free") : t("paid")}
			</span>
		</li>
	);
}
