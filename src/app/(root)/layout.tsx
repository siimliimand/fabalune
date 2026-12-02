import type { Metadata } from "next";
import { ThemeColorMeta } from "@/components/layout/ThemeColorMeta";
import { generateRootMetadata } from "@/lib/seo/root-metadata";
import "../globals.css";

/**
 * Root layout of the pages OUTSIDE a language segment: the language chooser
 * at `/` and the `/dev` tools. The language tree has its own root layout
 * (`src/app/[lang]/layout.tsx`) so `<html lang>` follows the URL
 * (fix-design-review-findings decision 1). The chooser is English by
 * default; each language entry on it carries its own `lang` attribute.
 */
export async function generateMetadata(): Promise<Metadata> {
	return generateRootMetadata();
}

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<link rel="icon" href="/favicon.svg" type="image/svg+xml"></link>
				<ThemeColorMeta />
			</head>
			<body className="antialiased">{children}</body>
		</html>
	);
}
