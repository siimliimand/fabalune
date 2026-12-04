import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ENABLED_LANGUAGES, isLang } from "@/lib/languages";
import { pageLanguagePaths, pagePath } from "@/lib/pages";
import { socialMetadata } from "@/lib/seo/page-metadata";
import { getSiteUrl } from "@/lib/seo/site-url-server";

/**
 * Whether a subscription can be bought. While false the page says
 * subscriptions are not open yet and shows no purchase action (billing spec
 * "Public pricing page"). `add-subscription-checkout` flips this together
 * with the checkout endpoint it ships; a build-time constant, not a runtime
 * flag, because the page is statically cached.
 */
const CHECKOUT_AVAILABLE = false;

export async function generateStaticParams() {
	return [];
}

export const dynamicParams = true;

export async function generateMetadata({
	params,
}: {
	params: Promise<{ lang: string }>;
}): Promise<Metadata> {
	const { lang } = await params;
	if (!isLang(lang)) {
		return {};
	}
	setRequestLocale(lang);
	const t = await getTranslations({ locale: lang, namespace: "pricing" });
	const origin = await getSiteUrl();
	return {
		title: `${t("title")} — Fabaluna`,
		description: t("description"),
		...socialMetadata({
			origin,
			path: pagePath(lang, "pricing"),
			versions: pageLanguagePaths("pricing", ENABLED_LANGUAGES),
			title: `${t("title")} — Fabaluna`,
			description: t("description"),
			lang,
		}),
	};
}

/**
 * The public pricing page (add-pricing-page): both plans with their prices,
 * what is free and what a subscription adds, Paddle as merchant of record,
 * the refund route. Static and indexable — it never reads the session or
 * `searchParams`; the signed-in checkout surface is `/{lang}/subscribe`
 * (add-subscription-checkout). Prices are message copy and must equal the
 * Paddle catalog (a unit test pins the English figures).
 */
export default async function PricingPage({ params }: { params: Promise<{ lang: string }> }) {
	const { lang } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	setRequestLocale(lang);
	const t = await getTranslations("pricing");
	const plans = ["yearly", "monthly"] as const;
	return (
		<article className="py-4">
			<h1 className="text-3xl font-semibold">{t("title")}</h1>
			<p className="mt-3 max-w-prose text-neutral-700">{t("promise")}</p>

			<section aria-labelledby="plans-heading" className="mt-8">
				<h2 id="plans-heading" className="text-xl font-semibold">
					{t("plansHeading")}
				</h2>
				<ul className="mt-4 grid gap-4 sm:grid-cols-2">
					{plans.map((plan) => (
						<li
							key={plan}
							data-testid={`plan-${plan}`}
							className={`rounded border p-4 ${plan === "yearly" ? "border-neutral-900" : "border-neutral-300"}`}
						>
							<h3 className="text-lg font-semibold">
								{t(`${plan}.name`)}
								{plan === "yearly" ? (
									<span className="ml-2 rounded bg-neutral-900 px-2 py-0.5 text-xs font-medium text-white">
										{t("yearly.badge")}
									</span>
								) : null}
							</h3>
							<p className="mt-2 text-2xl font-semibold">
								{t(`${plan}.price`)}{" "}
								<span className="text-base font-normal">{t(`${plan}.period`)}</span>
							</p>
							<p className="mt-1 text-sm text-neutral-600">
								{t("vatNote")} · {t(`${plan}.note`)}
							</p>
						</li>
					))}
				</ul>
			</section>

			{CHECKOUT_AVAILABLE ? null : (
				<section
					aria-labelledby="status-heading"
					data-testid="pricing-status"
					className="mt-6 max-w-prose rounded border border-neutral-300 p-4"
				>
					<h2 id="status-heading" className="text-lg font-semibold">
						{t("statusHeading")}
					</h2>
					<p className="mt-2 text-neutral-700">{t("statusBody")}</p>
					<Link
						href={`/${lang}`}
						className="mt-4 inline-flex min-h-11 items-center rounded border border-neutral-900 bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700"
					>
						{t("cta")}
					</Link>
				</section>
			)}

			<div className="mt-8 grid gap-6 sm:grid-cols-2">
				<section aria-labelledby="free-heading">
					<h2 id="free-heading" className="text-lg font-semibold">
						{t("freeHeading")}
					</h2>
					<ul className="mt-2 list-disc space-y-1 pl-5 text-neutral-700">
						{(t.raw("free") as string[]).map((item) => (
							<li key={item}>{item}</li>
						))}
					</ul>
				</section>
				<section aria-labelledby="paid-heading">
					<h2 id="paid-heading" className="text-lg font-semibold">
						{t("paidHeading")}
					</h2>
					<ul className="mt-2 list-disc space-y-1 pl-5 text-neutral-700">
						{(t.raw("paid") as string[]).map((item) => (
							<li key={item}>{item}</li>
						))}
					</ul>
				</section>
			</div>

			<section aria-labelledby="pay-heading" className="mt-8 max-w-prose">
				<h2 id="pay-heading" className="text-lg font-semibold">
					{t("payHeading")}
				</h2>
				<p className="mt-2 text-neutral-700">{t("payBody")}</p>
				<p className="mt-3 flex flex-wrap gap-x-6">
					<Link
						href={pagePath(lang, "refund")}
						className="inline-flex min-h-11 items-center underline hover:no-underline"
					>
						{t("refundLink")}
					</Link>
					<Link
						href={pagePath(lang, "terms")}
						className="inline-flex min-h-11 items-center underline hover:no-underline"
					>
						{t("termsLink")}
					</Link>
				</p>
			</section>

			<p className="mt-6 text-sm text-neutral-600">{t("disclosure")}</p>
		</article>
	);
}
