"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Progressive enhancement for the language switcher (fix-site-review-findings
 * 4.9): the server renders each language link to that language's home (the
 * layout cannot know the page); once mounted, and on every navigation, the
 * links are re-pointed at the current page's equivalent. The source is the
 * page's own `<link rel="alternate" hreflang>` cluster, which lists exactly
 * the published translations — a page without one keeps the home link.
 */
export function LanguageLinkSync() {
	const pathname = usePathname();
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-run on every navigation
	useEffect(() => {
		const alternates = new Map<string, string>();
		for (const link of document.head.querySelectorAll<HTMLLinkElement>(
			'link[rel="alternate"][hreflang]',
		)) {
			alternates.set(link.hreflang, link.href);
		}
		for (const anchor of document.querySelectorAll<HTMLAnchorElement>("a[data-language-link]")) {
			const lang = anchor.getAttribute("data-language-link") ?? "";
			const home = anchor.getAttribute("data-home-href") ?? anchor.getAttribute("href") ?? "";
			const target = alternates.get(lang);
			anchor.setAttribute("href", target ? new URL(target).pathname : home);
		}
	}, [pathname]);
	return null;
}
