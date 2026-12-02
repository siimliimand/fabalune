import Link from "next/link";
import { getTranslations } from "next-intl/server";

export type Breadcrumb = { label: string; href: string };

/**
 * The breadcrumbs of a story address: Home → Stories → title (and episode).
 * Labels arrive translated from the page; the component owns the shape and
 * the aria contract only.
 */
export async function Breadcrumbs({ items }: { items: readonly Breadcrumb[] }) {
	const t = await getTranslations("story");
	return (
		<nav aria-label={t("breadcrumbLabel")} className="text-sm text-neutral-500">
			<ol className="flex flex-wrap items-center gap-1">
				{items.map((item, index) => (
					<li key={item.href} className="flex min-h-11 items-center gap-1">
						{index > 0 && <span aria-hidden="true">/</span>}
						{index === items.length - 1 ? (
							<span aria-current="page">{item.label}</span>
						) : (
							<Link href={item.href} className="inline-flex min-h-11 items-center hover:underline">
								{item.label}
							</Link>
						)}
					</li>
				))}
			</ol>
		</nav>
	);
}
