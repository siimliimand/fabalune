import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { Lang } from "@/lib/languages";
import { type LanguagePath, otherLanguageLinks } from "@/lib/seo/alternates";

/**
 * "Also in Deutsch" on story pages (add-language-switcher decision 3): the
 * same story in each OTHER enabled language that has a published, reviewed
 * version. `versions` is the page's own published-only siblings mapped by
 * storyVersionPaths (beta siblings never reach it), so the component cannot
 * offer a beta version. Renders nothing for a single-language story.
 */
export async function OtherLanguages({
	lang,
	versions,
}: {
	lang: Lang;
	versions: readonly LanguagePath[];
}) {
	const links = otherLanguageLinks(lang, versions);
	if (links.length === 0) {
		return null;
	}
	const t = await getTranslations({ locale: lang, namespace: "story" });
	return (
		<p className="mt-1 text-sm text-neutral-500" data-testid="other-languages">
			{t("alsoIn")}{" "}
			{links.map((link, index) => (
				<span key={link.lang}>
					{index > 0 && ", "}
					<Link
						href={link.href}
						hrefLang={link.lang}
						lang={link.lang}
						className="underline hover:no-underline"
					>
						{link.name}
					</Link>
				</span>
			))}
		</p>
	);
}
