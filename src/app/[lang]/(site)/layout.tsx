import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AnalyticsBeacon } from "@/components/analytics/AnalyticsBeacon";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { BedtimeToggle } from "@/components/player/BedtimeToggle";
import { readAnalyticsToken } from "@/lib/analytics/web-beacon";
import { isLang } from "@/lib/languages";
import { getBedtimeStrings } from "@/lib/player/page-strings";
import { sectionPath } from "@/lib/sections";

/**
 * The site chrome of a language (design decision 8, add-story-pages task 4.2):
 * header, footer, AI-narration label, analytics beacon — for every page of
 * the language. It sits one level BELOW the root layout
 * (`src/app/[lang]/layout.tsx`, which renders `<html lang>`), so the
 * validation below can raise `notFound()` and still be caught by
 * `src/app/[lang]/not-found.tsx` (a root layout's own `notFound()` falls past
 * every not-found boundary to the framework default). Pages that raise
 * `notFound()` are caught by `./not-found.tsx`, inside this chrome.
 *
 * There is no middleware/proxy (Next.js 16 "proxy.ts" support in OpenNext is
 * experimental and on-demand ISR requests bypass it), so language validation
 * lives here: any URL whose first segment is not an enabled language renders
 * the localized 404 page.
 *
 * `setRequestLocale(lang)` runs here for the whole request — without
 * middleware, next-intl only learns the locale through that call, and without
 * it every getTranslations() would fall back to the request config's default.
 */

export default async function SiteLayout({
	children,
	params,
}: {
	children: React.ReactNode;
	params: Promise<{ lang: string }>;
}) {
	const { lang } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);

	const t = await getTranslations("nav");
	const storiesHref = sectionPath(lang, "stories");
	// Cookieless Web Analytics, ONLY while the token is configured
	// (launch-free-mvp design decision 5): absent token renders nothing —
	// the pinned default locally and in CI. See AnalyticsBeacon for the
	// posture (the only client-side analytics the site carries, plan §7.8).
	const analyticsToken = await readAnalyticsToken();

	return (
		<div className="bedtime-scope mx-auto flex min-h-screen max-w-3xl flex-col px-4">
			<header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3">
				<Link href={`/${lang}`} className="inline-flex min-h-11 items-center text-lg font-semibold">
					{t("siteName")}
				</Link>
				<div className="ml-auto flex items-center gap-3">
					<nav aria-label={t("stories")} className="flex gap-3 text-sm">
						<Link href={storiesHref} className="inline-flex min-h-11 items-center hover:underline">
							{t("stories")}
						</Link>
						{/* Plain link, no per-user state: ISR-safe by design (design
					    decision 1). Signed-out visitors get the account page's
					    sign-in prompt. */}
						<Link
							href={`/${lang}/account`}
							className="inline-flex min-h-11 items-center hover:underline"
						>
							{t("account")}
						</Link>
					</nav>
					{/* Bedtime on every page of the tree (refine-bedtime-ritual
				    decision 2): the parent can dim the home page before the
				    first story, not only beside a player. */}
					<div className="flex items-center gap-1.5">
						<LanguageSwitcher lang={lang} />
						<BedtimeToggle strings={await getBedtimeStrings()} />
					</div>
				</div>
			</header>
			<main className="flex-1">{children}</main>
			{/* Cookieless Web Analytics beacon while its token is configured
			    (launch-free-mvp design decision 5) — renders nothing otherwise. */}
			<AnalyticsBeacon token={analyticsToken} />
			<SiteFooter lang={lang} />
		</div>
	);
}
