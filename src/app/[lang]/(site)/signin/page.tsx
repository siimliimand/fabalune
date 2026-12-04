import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isLang } from "@/lib/languages";
import { SignInForm, type SignInStrings } from "./sign-in-form";

export const metadata: Metadata = {
	title: "Sign in",
	// The sign-in surface is private: never indexed (the accounts baseline's
	// crawler policy excludes it too — robots.ts disallows the path).
	robots: { index: false, follow: false },
};

/**
 * ISR generated on first request, never at build time — the same block as
 * every [lang] page (next build cannot read the database, and this page
 * additionally reads the runtime TURNSTILE_SITE_KEY binding, which only
 * exists inside a request context). The page reads NO searchParams: a
 * statically-rendered route that touches searchParams cannot render in the
 * ISR pass — the heart's `?return=` value is resolved client-side by the
 * form (it builds the callbackURL at submit time anyway).
 */
export async function generateStaticParams() {
	return [];
}

export const dynamicParams = true;

/**
 * The localized sign-in page (add-free-accounts task 3.1, design decision
 * 1): `/{lang}/signin` replaces the spike's top-level `/signin` (deleted),
 * in the language tree so the layout's isLang gate validates the address
 * and the page is localized like every other.
 *
 * The Turnstile SITE key reaches the form from the RUNTIME binding (design
 * decision 2) — the same runtime-origin logic as SITE_URL, never a
 * build-time NEXT_PUBLIC_*. Dev/preview/staging carry Cloudflare's
 * documented always-pass dummy site key; production's real key is a C13
 * launch step. Absent key → no widget renders; the server-side gate's
 * fail-closed posture (and the development skip) decide what a send does.
 *
 * Reading the runtime binding makes the page dynamic — acceptable for a
 * noindex, never-cached sign-in surface.
 */
export default async function SignInPage({ params }: { params: Promise<{ lang: string }> }) {
	const { lang } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);

	const t = await getTranslations("signin");
	// The runtime binding read uses the ASYNC context accessor: this page
	// renders through the ISR path (first request), where the sync
	// `getCloudflareContext()` has no request context on the stack — the
	// same distinction as getDb vs getDbAsync (src/db/client.ts).
	const { env } = await getCloudflareContext({ async: true });
	const siteKey =
		typeof env.TURNSTILE_SITE_KEY === "string" && env.TURNSTILE_SITE_KEY.length > 0
			? env.TURNSTILE_SITE_KEY
			: null;

	const strings: SignInStrings = {
		emailLabel: t("emailLabel"),
		sendLink: t("sendLink"),
		sending: t("sending"),
		sent: t("sent"),
		sendError: t("sendError"),
		challengeRequired: t("challengeRequired"),
		googleButton: t("googleButton"),
		googleRedirecting: t("googleRedirecting"),
		googleError: t("googleError"),
		widgetLabel: t("widgetLabel"),
	};

	return (
		<div className="py-8">
			<h1 className="text-3xl font-semibold">{t("title")}</h1>
			<p className="mt-2 max-w-prose text-neutral-600">{t("lead")}</p>
			<SignInForm lang={lang} siteKey={siteKey} strings={strings} />
		</div>
	);
}
