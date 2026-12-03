import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { HowStoriesAreMade } from "@/components/home/HowStoriesAreMade";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { BedtimeToggle } from "@/components/player/BedtimeToggle";
import { JsonLd } from "@/components/seo/JsonLd";
import { LANGUAGE_SUGGEST_SCRIPT } from "@/lib/language-suggest";
import { DEFAULT_LANG, ENABLED_LANGUAGES, LANGUAGE_NAMES } from "@/lib/languages";
import { pagePath } from "@/lib/pages";
import { BEDTIME_BOOTSTRAP_SCRIPT } from "@/lib/player/bedtime";
import { organizationNode, websiteNode } from "@/lib/seo/jsonld";
import { socialMetadata } from "@/lib/seo/page-metadata";
import { getSiteUrl } from "@/lib/seo/site-url-server";

/**
 * The root address is a static language chooser (localization spec
 * "Language chooser"): exactly the enabled languages, each named in its own
 * language, linked to its home page. Above the list sit the front-door
 * illustration, the wordmark (visually hidden — the picture carries the
 * name) and one plain sentence on what the site is; after the list, the
 * "how a story is made" section. No tracking, no locale guessing, no
 * redirect — the visitor picks. Disabled languages are not listed and their
 * pages 404 (the [lang] layout's validation).
 *
 * This page renders OUTSIDE [lang], so no `setRequestLocale` exists here;
 * every translation call pins its locale explicitly, which keeps the page
 * fully static (no request-scoped API is touched during the prerender).
 */

const TITLE = "Fabaluna — classic stories for children in English and German";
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

export default async function LanguageChooserPage() {
	// Each row's one-line lead is read from THAT language's own catalog, so a
	// German parent reads German before the tap. Locale pinned explicitly:
	// the page stays static (no request-scoped API).
	const links = await Promise.all(
		ENABLED_LANGUAGES.map(async (lang) => ({
			lang,
			name: LANGUAGE_NAMES[lang],
			href: `/${lang}`,
			...(await (async () => {
				const own = await getTranslations({ locale: lang, namespace: "chooser" });
				return { lead: own("rowLead"), suggest: own("continueIn") };
			})()),
		})),
	);
	const origin = await getSiteUrl();
	// The chooser is a public page too (refine-bedtime-ritual decision 2): it
	// runs the same pre-paint bootstrap, sits inside .bedtime-scope and
	// offers the bedtime control — an evening visitor's first screen is dark.
	return (
		<div className="bedtime-scope mx-auto flex min-h-screen max-w-3xl flex-col px-4">
			{/* biome-ignore lint/security/noDangerouslySetInnerHtml: the bootstrap is a fixed string built in src/lib/player/bedtime.ts — no user input can reach it — and an INLINE script is the point: it must run before first paint. Allowed by the nonce-free CSP of public pages. */}
			<script dangerouslySetInnerHTML={{ __html: BEDTIME_BOOTSTRAP_SCRIPT }} />
			<JsonLd node={websiteNode({ url: origin, inLanguage: [...ENABLED_LANGUAGES] })} />
			<JsonLd
				node={organizationNode({
					url: origin,
					description: DESCRIPTION,
					logo: `${origin}/icon-512.png`,
					publishingPrinciples: `${origin}${pagePath(DEFAULT_LANG, "editorial-policy")}`,
				})}
			/>
			<ChooserCopy links={links} />
			{/* The shared footer: AI-narration disclosure + legal links. No
			    analytics beacon here — the chooser must not track. */}
			<SiteFooter lang={DEFAULT_LANG} />
		</div>
	);
}

async function ChooserCopy({
	links,
}: {
	links: Array<{ lang: string; name: string; href: string; lead: string; suggest: string }>;
}) {
	const t = await getTranslations({ locale: DEFAULT_LANG, namespace: "chooser" });
	const player = await getTranslations({ locale: DEFAULT_LANG, namespace: "player" });
	return (
		<>
			<header className="flex justify-end py-3">
				<BedtimeToggle strings={{ label: player("bedtime"), short: player("bedtimeShort") }} />
			</header>
			{/* The Night Shelf's front door: the front-door illustration (the
			    site's second sanctioned image, DESIGN.md "The Front-door
			    Illustration") fills the widened column; everything below stays
			    in the reading measure. The picture dims at bedtime through the
			    shared .bedtime-scope img rule, like a cover. */}
			<main className="flex flex-1 flex-col justify-center pb-10">
				{/* biome-ignore lint/performance/noImgElement: design decision 3 — plain <img>, no next/image (the covers' precedent). Renditions are same-origin WebP; the fixed 1536×1024 reserves the 3:2 and prevents layout shift. */}
				<img
					src="/front-door/fabaluna.v1-1152.webp"
					srcSet="/front-door/fabaluna.v1-768.webp 768w, /front-door/fabaluna.v1-1152.webp 1152w, /front-door/fabaluna.v1-1536.webp 1536w"
					sizes="(min-width: 800px) 768px, 100vw"
					alt={t("illustrationAlt")}
					width={1536}
					height={1024}
					loading="eager"
					fetchPriority="high"
					decoding="async"
					className="h-auto w-full rounded-lg border border-neutral-200"
				/>
				<div className="mx-auto w-full max-w-xl">
					{/* The wordmark is the page's h1 for screen readers; the
					    illustration above carries the name, so the heading is
					    hidden visually (a second painted-under wordmark would read
					    as a duplicate; the alt text does not repeat the name). */}
					<h1 className="sr-only">Fabaluna</h1>
					<p className="mt-3 max-w-prose text-lg text-neutral-700">{t("tagline")}</p>
					<p className="mt-3 max-w-prose text-neutral-700">{t("statement")}</p>
					{/* The device-language suggestion (add-language-switcher decision 6):
					    one hidden line per enabled language, written in that language;
					    the fixed script right after unhides the one matching the
					    device. No redirect, nothing stored or sent; without scripts
					    (or a match) the plain chooser below is all there is. */}
					<div>
						{links.map((link) => (
							<p
								key={link.lang}
								className="mt-8"
								hidden
								data-suggest={link.lang}
								suppressHydrationWarning
							>
								<Link
									href={link.href}
									hrefLang={link.lang}
									lang={link.lang}
									className="flex min-h-14 items-center rounded-lg border border-neutral-300 px-4 text-lg font-medium transition-colors hover:bg-neutral-100"
								>
									{link.suggest}
								</Link>
							</p>
						))}
					</div>
					{/* biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed string built in src/lib/language-suggest.ts — no user input can reach it — and an INLINE script is the point: it must run before the list paints. Allowed by the nonce-free CSP of public pages. */}
					<script dangerouslySetInnerHTML={{ __html: LANGUAGE_SUGGEST_SCRIPT }} />
					<nav aria-labelledby="chooser-heading" className="mt-10">
						<h2
							id="chooser-heading"
							className="text-sm font-semibold tracking-wide text-neutral-500 uppercase"
						>
							{t("heading")}
						</h2>
						<ul className="mt-3 border-t border-neutral-200">
							{links.map((link) => (
								<li key={link.lang} className="border-b border-neutral-200">
									<Link
										href={link.href}
										hrefLang={link.lang}
										lang={link.lang}
										className="flex min-h-14 items-center justify-between gap-3 px-1 py-2 transition-colors hover:bg-neutral-100"
									>
										<span className="flex flex-col">
											<span className="text-lg font-medium">{link.name}</span>
											<span className="text-sm text-neutral-600">{link.lead}</span>
										</span>
										<span aria-hidden="true" className="text-neutral-500">
											→
										</span>
									</Link>
								</li>
							))}
						</ul>
					</nav>
					<p className="mt-4 text-sm text-neutral-500">{t("note")}</p>
					{/* The four steps, the example and the policy link — in the
					    page's language (localization "How a story is made, after
					    the list"). */}
					<HowStoriesAreMade lang={DEFAULT_LANG} />
				</div>
			</main>
		</>
	);
}
