import type { Metadata, Viewport } from "next";
import {
	DEFAULT_OG_PATH,
	OG_IMAGE_ALT,
	OG_IMAGE_HEIGHT,
	OG_IMAGE_WIDTH,
} from "@/lib/seo/page-metadata";
import { siteUrl } from "@/lib/seo/site-url";
import { getSiteUrl } from "@/lib/seo/site-url-server";
import "./globals.css";

// metadataBase + the default card come from the same runtime origin as every
// page's canonical/og:url (add-seo-base task 2.1). The pages compose their
// absolute addresses themselves, so metadataBase is not load-bearing — it is
// the framework's fallback for any URL-based field a route forgets. At build
// time (the static chooser prerender) getSiteUrl falls back to the fixed
// production constant, the same one robots.txt bakes.
export async function generateMetadata(): Promise<Metadata> {
	const origin = await getSiteUrl();
	return {
		metadataBase: new URL(origin),
		title: "Fabaluna",
		description: "Classic stories for children, told aloud.",
		icons: {
			icon: "/favicon.svg",
			// Home-screen install on iOS reads the apple-touch-icon link (task
			// 3.1); Android uses the manifest's icons.
			apple: "/apple-touch-icon.png",
		},
		appleWebApp: {
			capable: true,
			title: "Fabaluna",
			statusBarStyle: "default",
		},
		openGraph: {
			type: "website",
			siteName: "Fabaluna",
			images: [
				{
					url: siteUrl(origin, DEFAULT_OG_PATH),
					width: OG_IMAGE_WIDTH,
					height: OG_IMAGE_HEIGHT,
					alt: OG_IMAGE_ALT,
				},
			],
		},
		twitter: {
			card: "summary_large_image",
		},
	};
}

// theme_color belongs to the viewport export (Next.js metadata docs); it
// feeds the manifest's theme_color and the browser UI color.
export const viewport: Viewport = {
	themeColor: "#ffffff",
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<link rel="icon" href="/favicon.svg" type="image/svg+xml"></link>
			</head>
			<body className="antialiased">{children}</body>
		</html>
	);
}
