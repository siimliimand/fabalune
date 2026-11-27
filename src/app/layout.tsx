import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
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
};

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
		<html lang="en">
			<head>
				<link rel="icon" href="/favicon.svg" type="image/svg+xml"></link>
			</head>
			<body className="antialiased">{children}</body>
		</html>
	);
}
