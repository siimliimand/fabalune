import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getDb } from "@/db/client";
import { getWeeklyOptIn } from "@/db/queries/email";
import { listFavoriteStories } from "@/db/queries/favorites";
import { getAuth } from "@/lib/auth/server";
import { isLang } from "@/lib/languages";
import { sectionPath } from "@/lib/sections";
import { DeleteAccountSection } from "./delete-account";
import { EmailPreferencesSection } from "./email-preferences";
import { SignOutButton } from "./sign-out-button";
import type { AccountStrings } from "./strings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
	title: "Your account",
	// The account area is private: never indexed (robots.ts disallows the
	// path as well — the accounts baseline's crawler policy).
	robots: { index: false, follow: false },
};

/**
 * The account area (add-free-accounts task 3.2, design decisions 1 and 3):
 * `/{lang}/account` — the ONLY page that renders per-user state, allowed to
 * be dynamic (force-dynamic) and excluded from robots. Signed-out visitors
 * are asked to sign in with zero data shown (the ADDED "Account area"
 * requirement's second scenario).
 *
 * Favorites resolve server-side into best-available-version links (design
 * decision 3): the current language's published, unrestricted version
 * preferred, else any published version — a favorite never disappears
 * because the viewer switched language (listFavoriteStories in the query
 * layer).
 */
export default async function AccountPage({ params }: { params: Promise<{ lang: string }> }) {
	const { lang } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);

	const t = await getTranslations("account");

	// Same per-request auth construction as the API routes (design decision
	// 9); sync request context is valid during dynamic rendering.
	const auth = getAuth(getCloudflareContext().env);
	const session = await auth.api.getSession({ headers: await headers() });

	const strings: AccountStrings = {
		signInPrompt: t("signInPrompt"),
		signInAction: t("signInAction"),
		signedInAs: t("signedInAs"),
		favoritesTitle: t("favoritesTitle"),
		favoritesEmpty: t("favoritesEmpty"),
		signOut: t("signOut"),
		deleteTitle: t("deleteTitle"),
		deleteBody: t("deleteBody"),
		deleteConfirmLabel: t("deleteConfirmLabel", { email: session?.user.email ?? "" }),
		deleteButton: t("deleteButton"),
		deleting: t("deleting"),
		deleteReauthRequired: t("deleteReauthRequired"),
		deleteReauthButton: t("deleteReauthButton"),
		deleteCancelFirst: t("deleteCancelFirst"),
		deleteError: t("deleteError"),
		emailTitle: t("emailTitle"),
		emailBody: t("emailBody"),
		emailOptIn: t("emailOptIn"),
		emailSaved: t("emailSaved"),
		emailError: t("emailError"),
		emailSessionLost: t("emailSessionLost"),
	};

	if (!session) {
		return (
			<div className="py-8">
				<h1 className="text-3xl font-semibold">{t("title")}</h1>
				<p className="mt-3 max-w-prose text-neutral-600">{strings.signInPrompt}</p>
				<p className="mt-4">
					<Link
						href={`/${lang}/signin`}
						className="inline-flex min-h-11 items-center rounded border border-neutral-900 bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700"
					>
						{strings.signInAction}
					</Link>
				</p>
			</div>
		);
	}

	const favorites = await listFavoriteStories(getDb(), session.user.id, lang);
	// Each favorite links under ITS OWN version's language tree: the query
	// falls back to another language's version when the viewer's is missing
	// or restricted, and that slug only resolves under its own prefix. A
	// version in a language this deployment does not serve has no page —
	// it is listed unlinked rather than linked to a 404.
	const favoriteHref = (favorite: { lang: string; slug: string }): string | null =>
		isLang(favorite.lang) ? `${sectionPath(favorite.lang, "stories")}/${favorite.slug}` : null;
	const weeklyOptIn = await getWeeklyOptIn(getDb(), session.user.id);

	return (
		<div className="py-8">
			<h1 className="text-3xl font-semibold">{t("title")}</h1>
			<p className="mt-2 text-sm text-neutral-600">
				{strings.signedInAs} <span className="font-medium">{session.user.email}</span>
			</p>

			<section aria-labelledby="favorites-heading" className="mt-8">
				<h2 id="favorites-heading" className="text-lg font-semibold">
					{strings.favoritesTitle}
				</h2>
				{favorites.length === 0 ? (
					<p className="mt-2 text-sm text-neutral-500">{strings.favoritesEmpty}</p>
				) : (
					<ul className="mt-3 space-y-2">
						{favorites.map((favorite) => {
							const href = favoriteHref(favorite);
							return (
								<li key={favorite.storyId}>
									{href === null ? (
										<span>{favorite.title}</span>
									) : (
										<Link
											href={href}
											hrefLang={favorite.lang}
											className="inline-flex min-h-11 items-center underline hover:no-underline"
										>
											{favorite.title}
										</Link>
									)}
									<span className="text-sm text-neutral-500">
										{" · "}
										{favorite.type === "book" ? "📖" : "📕"}
									</span>
								</li>
							);
						})}
					</ul>
				)}
			</section>

			<EmailPreferencesSection lang={lang} initialOptIn={weeklyOptIn} strings={strings} />

			<section className="mt-8">
				<SignOutButton label={strings.signOut} />
			</section>

			<DeleteAccountSection email={session.user.email} lang={lang} strings={strings} />
		</div>
	);
}
