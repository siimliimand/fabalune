import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";

/**
 * The locked presentation of a paid episode (design decision 6): the episode
 * text stays free to read above this panel; the panel carries the
 * subscription offer copy with NO price and NO checkout link — prices come
 * from the server and the `plans` table does not exist yet (Stage 2,
 * `add-subscription-checkout` wires the real C14/C15 flow). The one action
 * it offers today is sign-in: favorites and resume exist for free accounts
 * right now (the 2026-11-28 critique's P1 — the panel was a dead end).
 */
export async function LockedPanel() {
	const t = await getTranslations("locked");
	const locale = await getLocale();
	return (
		<aside className="my-6 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
			<h2 className="font-semibold">{t("title")}</h2>
			<p className="mt-2 text-sm text-neutral-600">{t("body")}</p>
			<p className="mt-2 text-sm text-neutral-500">{t("note")}</p>
			<p className="mt-3 text-sm">
				{/* A link that looks like one (the 2026-12-01 critique). */}
				<Link
					href={`/${locale}/signin`}
					className="inline-flex min-h-11 items-center font-medium underline hover:no-underline"
				>
					{t("signIn")}
				</Link>{" "}
				<span className="text-neutral-600">{t("signInHint")}</span>
			</p>
		</aside>
	);
}
