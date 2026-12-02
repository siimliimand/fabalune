import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { ThemeColorMeta } from "@/components/layout/ThemeColorMeta";
import { DEFAULT_LANG, isLang } from "@/lib/languages";
import { BEDTIME_BOOTSTRAP_SCRIPT } from "@/lib/player/bedtime";
import { generateRootMetadata } from "@/lib/seo/root-metadata";
import "../globals.css";

export async function generateMetadata(): Promise<Metadata> {
	return generateRootMetadata();
}

/**
 * Root layout of the language tree (fix-design-review-findings decision 1,
 * superseding add-story-pages decision 8): it renders `<html lang={lang}>`
 * so every page declares the language of its content in the server-rendered
 * HTML. The chooser at `/` and `/dev` have their own root layout in
 * `src/app/(root)/`.
 *
 * It does NOT validate the segment: a root layout's own `notFound()` falls
 * past every not-found boundary to the framework's default page. Validation
 * and the site chrome live in `(site)/layout.tsx`; an invalid language lands
 * in `./not-found.tsx` (English — the default language — inside this
 * document, with the bedtime bootstrap below already applied).
 */
export default async function LangRootLayout({
	children,
	params,
}: Readonly<{
	children: React.ReactNode;
	params: Promise<{ lang: string }>;
}>) {
	const { lang } = await params;
	const valid = isLang(lang);
	const language = valid ? lang : DEFAULT_LANG;
	setRequestLocale(language);

	return (
		<html lang={language} suppressHydrationWarning>
			<head>
				<link rel="icon" href="/favicon.svg" type="image/svg+xml"></link>
				<ThemeColorMeta />
			</head>
			<body className="antialiased">
				{/* Bedtime mode applied before first paint (design decision 7): the
				    bootstrap reads the device-local preference and sets
				    [data-bedtime] on <html> synchronously, so a returning bedtime
				    listener never sees a light flash. Inline scripts are allowed by
				    the nonce-free CSP of public pages; the nonce CSPs planned for
				    /account and /admin never apply inside this tree. */}
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: the bootstrap is a fixed string built in src/lib/player/bedtime.ts — no user input can reach it — and an INLINE script is the point: it must run before first paint. Allowed by the nonce-free CSP of public pages (design decision 7). */}
				<script dangerouslySetInnerHTML={{ __html: BEDTIME_BOOTSTRAP_SCRIPT }} />
				{children}
			</body>
		</html>
	);
}
