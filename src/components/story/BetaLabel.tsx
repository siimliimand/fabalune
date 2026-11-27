import { getTranslations } from "next-intl/server";

/**
 * The visible beta label of a beta language version (localization spec "Beta
 * versions"): every beta page shows it next to the title, with the beta note
 * and the noindex directive (the page's generateMetadata owns the directive).
 */
export async function BetaLabel() {
	const t = await getTranslations("beta");
	return (
		<span className="rounded bg-amber-100 px-2 py-0.5 align-middle text-xs font-semibold tracking-wide text-amber-900 uppercase">
			{t("label")}
		</span>
	);
}
