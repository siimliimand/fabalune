import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ENABLED_LANGUAGES, LANGUAGE_NAMES, type Lang } from "@/lib/languages";
import { otherLanguageLinks, staticLanguagePaths } from "@/lib/seo/alternates";
import { LanguageLinks } from "./LanguageLinks";

/**
 * The header's language control (add-language-switcher decisions 1–2): a
 * native <details> disclosure, so it works without client scripts and on
 * ISR pages before hydration. The summary shows the current language's code;
 * the panel lists the OTHER enabled languages (each named in its own
 * language, linked to that language's home — the layout cannot know the
 * current page's equivalent without going dynamic; LanguageLinks then
 * re-points them at the page's own translation) and "All languages" → the
 * chooser at `/`. Nothing is stored and nothing is guessed.
 *
 * The locale is pinned explicitly, like SiteFooter's.
 */
export async function LanguageSwitcher({ lang }: { lang: Lang }) {
	const t = await getTranslations({ locale: lang, namespace: "nav" });
	const others = otherLanguageLinks(lang, staticLanguagePaths(`/${lang}`, ENABLED_LANGUAGES));
	return (
		<details className="relative" data-testid="language-switcher">
			<summary
				aria-label={`${t("language")}: ${LANGUAGE_NAMES[lang]}`}
				className="inline-flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded border border-neutral-300 px-2 text-sm text-neutral-600 transition-colors hover:bg-neutral-100 [&::-webkit-details-marker]:hidden"
			>
				{lang.toUpperCase()}
			</summary>
			<ul className="absolute right-0 z-10 mt-1 w-48 rounded-lg border border-neutral-200 bg-white py-1 text-sm shadow-none">
				<LanguageLinks
					items={others.map((link) => ({ lang: link.lang, name: link.name, homeHref: link.href }))}
				/>
				<li className="mt-1 border-t border-neutral-200 pt-1">
					<Link
						href="/"
						className="flex min-h-11 items-center px-3 text-neutral-600 hover:bg-neutral-100"
					>
						{t("allLanguages")}
					</Link>
				</li>
			</ul>
		</details>
	);
}
