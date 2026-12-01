import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AnalyticsBeacon } from "@/components/analytics/AnalyticsBeacon";
import { BedtimeToggle } from "@/components/player/BedtimeToggle";
import { readAnalyticsToken } from "@/lib/analytics/web-beacon";
import { isLang } from "@/lib/languages";
import { BEDTIME_BOOTSTRAP_SCRIPT } from "@/lib/player/bedtime";
import { getBedtimeStrings } from "@/lib/player/page-strings";
import { sectionPath } from "@/lib/sections";

/**
 * Language segment layout (design decision 8, add-story-pages task 4.2).
 *
 * There is no middleware/proxy (Next.js 16 "proxy.ts" support in OpenNext is
 * experimental and on-demand ISR requests bypass it), so language validation
 * lives here: any URL whose first segment is not an enabled language renders
 * the 404 page. The root layout owns `<html lang>`; this layout must not
 * restructure it.
 *
 * This is also where `setRequestLocale(lang)` runs for the whole request —
 * without middleware, next-intl only learns the locale through that call,
 * and without it every getTranslations() would fall back to the request
 * headers and opt the ISR pages into dynamic rendering. Pages call it too
 * (their generateMetadata can run in its own scope); the call is cached per
 * render, so repeats are free.
 *
 * The header/footer chrome carries the mandatory editorial disclosure line
 * (AI-narration label) on every page of the language tree.
 */
export default async function LangLayout({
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
			{/* Bedtime mode applied before first paint (design decision 7): the
			    bootstrap reads the device-local preference and sets
			    [data-bedtime] on <html> synchronously, so a returning bedtime
			    listener never sees a light flash. Inline scripts are allowed by
			    the nonce-free CSP of public pages; the nonce CSPs planned for
			    /account and /admin never apply inside this tree. */}
			{/* biome-ignore lint/security/noDangerouslySetInnerHtml: the bootstrap is a fixed string built in src/lib/player/bedtime.ts — no user input can reach it — and an INLINE script is the point: it must run before first paint. Allowed by the nonce-free CSP of public pages (design decision 7). */}
			<script dangerouslySetInnerHTML={{ __html: BEDTIME_BOOTSTRAP_SCRIPT }} />
			<header className="flex items-center justify-between gap-3 py-3">
				<Link href={`/${lang}`} className="text-lg font-semibold">
					{t("siteName")}
				</Link>
				<div className="flex items-center gap-4">
					<nav aria-label={t("stories")} className="flex gap-4 text-sm">
						<Link href={storiesHref} className="hover:underline">
							{t("stories")}
						</Link>
						{/* Plain link, no per-user state: ISR-safe by design (design
					    decision 1). Signed-out visitors get the account page's
					    sign-in prompt. */}
						<Link href={`/${lang}/account`} className="hover:underline">
							{t("account")}
						</Link>
					</nav>
					{/* Bedtime on every page of the tree (refine-bedtime-ritual
				    decision 2): the parent can dim the home page before the
				    first story, not only beside a player. */}
					<BedtimeToggle strings={await getBedtimeStrings()} />
				</div>
			</header>
			<main className="flex-1">{children}</main>
			{/* Cookieless Web Analytics beacon while its token is configured
			    (launch-free-mvp design decision 5) — renders nothing otherwise. */}
			<AnalyticsBeacon token={analyticsToken} />
			<footer className="border-t border-neutral-200 py-6 text-xs text-neutral-500">
				<p>{t("footerNote")}</p>
				<p className="mt-2 flex flex-wrap gap-3">
					<Link href={`/${lang}/about`} className="underline hover:no-underline">
						{t("about")}
					</Link>
					<Link href={`/${lang}/editorial-policy`} className="underline hover:no-underline">
						{t("editorialPolicy")}
					</Link>
					<Link href={`/${lang}/terms`} className="underline hover:no-underline">
						{t("terms")}
					</Link>
					<Link href={`/${lang}/privacy`} className="underline hover:no-underline">
						{t("privacy")}
					</Link>
					<Link href={`/${lang}/refund`} className="underline hover:no-underline">
						{t("refund")}
					</Link>
					<Link href={`/${lang}/imprint`} className="underline hover:no-underline">
						{t("imprint")}
					</Link>
				</p>
			</footer>
		</div>
	);
}
