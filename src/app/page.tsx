import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DEFAULT_LANG, ENABLED_LANGUAGES, LANGUAGE_NAMES } from "@/lib/languages";
import { socialMetadata } from "@/lib/seo/page-metadata";
import { getSiteUrl } from "@/lib/seo/site-url-server";

/**
 * The root address is a static language chooser (localization spec
 * "Language chooser"): exactly the enabled languages, each named in its own
 * language, linked to its home page. No tracking, no locale guessing, no
 * redirect — the visitor picks. Disabled languages are not listed and their
 * pages 404 (the [lang] layout's validation).
 *
 * This page renders OUTSIDE [lang], so no `setRequestLocale` exists here;
 * every translation call pins its locale explicitly, which keeps the page
 * fully static (no request-scoped API is touched during the prerender).
 */

const TITLE = "Fabaluna — classic stories for children, told aloud";
const DESCRIPTION = "Public-domain classics, retold for children and narrated aloud.";

// The chooser's alternates: canonical site root, one hreflang entry per
// enabled language's home, x-default → the English home (add-seo-base
// task 2.1). Runtime origin read is safe here: this page prerenders at
// build (see below), where getSiteUrl falls back to the production constant.
export async function generateMetadata(): Promise<Metadata> {
	const origin = await getSiteUrl();
	return {
		title: TITLE,
		description: DESCRIPTION,
		...socialMetadata({
			origin,
			path: "/",
			title: TITLE,
			description: DESCRIPTION,
			lang: DEFAULT_LANG,
		}),
	};
}

export default function LanguageChooserPage() {
	const links = ENABLED_LANGUAGES.map((lang) => ({
		lang,
		name: LANGUAGE_NAMES[lang],
		href: `/${lang}`,
	}));
	return (
		<main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-6 text-center">
			<h1 className="text-3xl font-semibold">Fabaluna</h1>
			<ChooserCopy links={links} />
		</main>
	);
}

async function ChooserCopy({
	links,
}: {
	links: Array<{ lang: string; name: string; href: string }>;
}) {
	const t = await getTranslations({ locale: DEFAULT_LANG, namespace: "chooser" });
	return (
		<>
			<p className="text-neutral-600">{t("tagline")}</p>
			<nav aria-label={t("heading")}>
				<h2 className="mb-2 text-sm font-medium text-neutral-500">{t("heading")}</h2>
				<ul className="flex justify-center gap-3">
					{links.map((link) => (
						<li key={link.lang}>
							<Link
								href={link.href}
								hrefLang={link.lang}
								className="rounded-lg border border-neutral-300 px-4 py-2 font-medium hover:border-neutral-500"
							>
								{link.name}
							</Link>
						</li>
					))}
				</ul>
			</nav>
			<p className="text-xs text-neutral-400">{t("note")}</p>
		</>
	);
}
