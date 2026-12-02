import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { BedtimeSync } from "@/components/player/BedtimeSync";
import { isLang } from "@/lib/languages";
import { sectionPath } from "@/lib/sections";

/**
 * The text of the localized "page not found" (localization spec "Localized
 * not-found page"): the language of the address, a link to its home page and
 * one to its catalog. Shared by the in-chrome not-found of the site and the
 * bare one used when the language segment itself is invalid.
 */
export async function NotFoundBody() {
	const t = await getTranslations("notFound");
	const nav = await getTranslations("nav");
	const locale = await getLocale();
	const lang = isLang(locale) ? locale : "en";
	return (
		<section className="py-10">
			{/* A matched-route 404 reaches the browser as an error shell whose
			    inline scripts never run: apply bedtime here (player spec "Bedtime
			    mode", page not found). */}
			<BedtimeSync />
			<h1 className="text-2xl font-semibold">{t("title")}</h1>
			<p className="mt-3 max-w-prose text-neutral-700">{t("body")}</p>
			<ul className="mt-6 flex flex-col">
				<li>
					<Link
						href={`/${lang}`}
						className="inline-flex min-h-11 items-center font-medium underline hover:no-underline"
					>
						{nav("home")}
					</Link>
				</li>
				<li>
					<Link
						href={sectionPath(lang, "stories")}
						className="inline-flex min-h-11 items-center font-medium underline hover:no-underline"
					>
						{t("backHome")}
					</Link>
				</li>
			</ul>
		</section>
	);
}
