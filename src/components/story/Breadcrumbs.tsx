import Link from "next/link";

export type Breadcrumb = { label: string; href: string };

/**
 * The breadcrumbs of a story address: Home → Stories → title (and episode).
 * Labels arrive translated from the page; the component owns the shape and
 * the aria contract only.
 */
export function Breadcrumbs({ items }: { items: readonly Breadcrumb[] }) {
	return (
		<nav aria-label="Breadcrumb" className="text-sm text-neutral-500">
			<ol className="flex flex-wrap items-center gap-1">
				{items.map((item, index) => (
					<li key={item.href} className="flex items-center gap-1">
						{index > 0 && <span aria-hidden="true">/</span>}
						{index === items.length - 1 ? (
							<span aria-current="page">{item.label}</span>
						) : (
							<Link href={item.href} className="hover:underline">
								{item.label}
							</Link>
						)}
					</li>
				))}
			</ol>
		</nav>
	);
}
