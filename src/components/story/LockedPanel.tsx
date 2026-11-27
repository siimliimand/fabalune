import { getTranslations } from "next-intl/server";

/**
 * The locked presentation of a paid episode (design decision 6): the episode
 * text stays free to read above this panel; the panel carries the
 * subscription offer copy with NO price and NO checkout link — prices come
 * from the server and the `plans` table does not exist yet (Stage 2,
 * `add-subscription-checkout` wires the real C14/C15 flow).
 */
export async function LockedPanel() {
	const t = await getTranslations("locked");
	return (
		<aside className="my-6 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
			<h2 className="font-semibold">{t("title")}</h2>
			<p className="mt-2 text-sm text-neutral-600">{t("body")}</p>
			<p className="mt-2 text-xs text-neutral-500">{t("note")}</p>
		</aside>
	);
}
