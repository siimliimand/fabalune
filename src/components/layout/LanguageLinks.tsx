"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export type LanguageLinkItem = { lang: string; name: string; homeHref: string };

/**
 * The language switcher's links (fix-site-review-findings 4.9). The server
 * renders each one to that language's home (the layout cannot know the
 * page); once mounted, and on every navigation, each link points at the
 * current page's own translation. The source is the page's
 * `<link rel="alternate" hreflang>` cluster, which lists exactly the
 * published translations — a page without one keeps the home link.
 *
 * The target lives in React state, not in a DOM attribute: `<Link>`
 * navigates to its `href` prop on click, so a rewritten attribute alone
 * would still send the click to the home.
 */
export function LanguageLinks({ items }: { items: readonly LanguageLinkItem[] }) {
	const pathname = usePathname();
	const [targets, setTargets] = useState<Record<string, string>>({});

	// Next streams a client navigation's metadata into <head> after the
	// page renders, so a one-time read can still see the previous page's (or
	// no) alternates: re-read whenever <head> changes, and on navigation.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-read the head on every navigation
	useEffect(() => {
		const read = () => {
			const next: Record<string, string> = {};
			for (const link of document.head.querySelectorAll<HTMLLinkElement>(
				'link[rel="alternate"][hreflang]',
			)) {
				next[link.hreflang] = new URL(link.href).pathname;
			}
			setTargets((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
		};
		read();
		const observer = new MutationObserver(read);
		observer.observe(document.head, { childList: true, subtree: true, attributes: true });
		return () => observer.disconnect();
	}, [pathname]);

	return (
		<>
			{items.map((item) => (
				<li key={item.lang}>
					<Link
						href={targets[item.lang] ?? item.homeHref}
						hrefLang={item.lang}
						lang={item.lang}
						data-home-href={item.homeHref}
						className="flex min-h-11 items-center px-3 hover:bg-neutral-100"
					>
						{item.name}
					</Link>
				</li>
			))}
		</>
	);
}
