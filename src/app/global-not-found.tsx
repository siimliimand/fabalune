import type { Metadata } from "next";
import Link from "next/link";
import { BEDTIME_BOOTSTRAP_SCRIPT } from "@/lib/player/bedtime";
import "./globals.css";

/**
 * The 404 for addresses that match no route or sit outside every enabled
 * language (`experimental.globalNotFound`): Next skips the layouts for it, so
 * the page is a complete document that brings its own stylesheet and the
 * pre-paint bedtime bootstrap — a visitor in bedtime mode never gets a white
 * flash here (player spec "Bedtime mode"; the bootstrap also creates the
 * theme-colour tag in bedtime — rendering the tag here would duplicate it once
 * React hoists it on the client). It cannot know a language, so it
 * is written in English and links to the language chooser at `/`. Next
 * injects `noindex` for 404 responses.
 */
export const metadata: Metadata = {
	title: "Page not found — Fabaluna",
};

export default function GlobalNotFound() {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
			</head>
			<body className="antialiased">
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: the bootstrap is a fixed string built in src/lib/player/bedtime.ts — no user input can reach it — and an INLINE script is the point: it must run before first paint. */}
				<script dangerouslySetInnerHTML={{ __html: BEDTIME_BOOTSTRAP_SCRIPT }} />
				<main className="bedtime-scope mx-auto flex min-h-screen max-w-xl flex-col justify-center px-4 py-10">
					<h1 className="text-2xl font-semibold">This page does not exist</h1>
					<p className="mt-3 max-w-prose text-neutral-700">
						The address may be mistyped, or the story may not be available.
					</p>
					<p className="mt-6">
						<Link
							href="/"
							className="inline-flex min-h-11 items-center font-medium underline hover:no-underline"
						>
							Fabaluna — choose a language
						</Link>
					</p>
				</main>
			</body>
		</html>
	);
}
