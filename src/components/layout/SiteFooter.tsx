import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { Lang } from "@/lib/languages";
import { pagePath, type StaticPage } from "@/lib/pages";

/**
 * The site footer shared by the language tree and the root chooser: the
 * mandatory AI-narration disclosure line plus the info and legal links
 * (legal spec "Legal pages reachable and discoverable"; AGENTS.md: the
 * "Narrated by AI voices" label is mandatory everywhere).
 *
 * The locale is pinned explicitly so the footer is safe outside `[lang]`
 * (the chooser has no `setRequestLocale`) and keeps that page static. It
 * deliberately carries no analytics beacon — the chooser must not track.
 */
const LINKS: ReadonlyArray<{ page: StaticPage; key: string }> = [
	{ page: "about", key: "about" },
	{ page: "editorial-policy", key: "editorialPolicy" },
	{ page: "pricing", key: "pricing" },
	{ page: "terms", key: "terms" },
	{ page: "privacy", key: "privacy" },
	{ page: "refund", key: "refund" },
	{ page: "imprint", key: "imprint" },
];

export async function SiteFooter({ lang }: { lang: Lang }) {
	const t = await getTranslations({ locale: lang, namespace: "nav" });
	return (
		<footer className="border-t border-neutral-200 py-6 text-xs text-neutral-500">
			{/* The mandatory AI-narration disclosure line (AGENTS.md); the testid
				lets the e2e bedtime-contrast check find it on pages without an
				AboutBlock (the chooser). */}
			<p data-testid="footer-disclosure">{t("footerNote")}</p>
			<p className="mt-1 flex flex-wrap gap-x-4">
				{LINKS.map((link) => (
					<Link
						key={link.page}
						href={pagePath(lang, link.page)}
						className="inline-flex min-h-11 items-center underline hover:no-underline"
					>
						{t(link.key)}
					</Link>
				))}
			</p>
		</footer>
	);
}
