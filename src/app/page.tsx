import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BedtimeToggle } from "@/components/player/BedtimeToggle";
import { DEFAULT_LANG, ENABLED_LANGUAGES, LANGUAGE_NAMES } from "@/lib/languages";
import { BEDTIME_BOOTSTRAP_SCRIPT } from "@/lib/player/bedtime";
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
	// The chooser is a public page too (refine-bedtime-ritual decision 2): it
	// runs the same pre-paint bootstrap, sits inside .bedtime-scope and
	// offers the bedtime control — an evening visitor's first screen is dark.
	return (
		<div className="bedtime-scope mx-auto flex min-h-screen max-w-xl flex-col px-4">
			{/* biome-ignore lint/security/noDangerouslySetInnerHtml: the bootstrap is a fixed string built in src/lib/player/bedtime.ts — no user input can reach it — and an INLINE script is the point: it must run before first paint. Allowed by the nonce-free CSP of public pages. */}
			<script dangerouslySetInnerHTML={{ __html: BEDTIME_BOOTSTRAP_SCRIPT }} />
			<ChooserCopy links={links} />
		</div>
	);
}

async function ChooserCopy({
	links,
}: {
	links: Array<{ lang: string; name: string; href: string }>;
}) {
	const t = await getTranslations({ locale: DEFAULT_LANG, namespace: "chooser" });
	const player = await getTranslations({ locale: DEFAULT_LANG, namespace: "player" });
	return (
		<>
			<header className="flex justify-end py-3">
				<BedtimeToggle strings={{ label: player("bedtime"), short: player("bedtimeShort") }} />
			</header>
			{/* The Night Shelf's front door: the name, one line of purpose, and the
			    languages as shelf rows — full-width, hairline-drawn, 56 px tall,
			    the thumb's target on a phone. No imagery (DESIGN.md). */}
			<main className="flex flex-1 flex-col justify-center pb-16">
				<h1 className="text-3xl font-semibold tracking-tight">Fabaluna</h1>
				<p className="mt-3 max-w-prose text-lg text-neutral-700">{t("tagline")}</p>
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
									className="flex min-h-14 items-center justify-between px-1 text-lg font-medium transition-colors hover:bg-neutral-100"
								>
									{link.name}
									<span aria-hidden="true" className="text-neutral-500">
										→
									</span>
								</Link>
							</li>
						))}
					</ul>
				</nav>
				<p className="mt-4 text-sm text-neutral-500">{t("note")}</p>
			</main>
		</>
	);
}
