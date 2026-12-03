import type { MetadataRoute } from "next";

/**
 * The web app manifest (add-audio-player task 3.1, design decision 8): the
 * site installs to a home screen with manifest + HTTPS alone — no service
 * worker (Chrome dropped the requirement; offline episodes belong to
 * `add-paid-streaming`, C15, the right moment to introduce a caching layer).
 *
 * Per the bundled manifest/progressive-web-apps guides. `start_url` is the
 * root language chooser (the chooser spec: the visitor picks); icons are the
 * PNGs scripts/generate-icons.ts renders from the favicon's mark (192/512 plus
 * a maskable variant). The splash background matches the icon's bedtime
 * ground so the launch screen is not a white flash; theme_color stays the
 * daylight value because the page's own theme-color meta drives the chrome.
 */
export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "Fabaluna — classic stories for children, told aloud",
		short_name: "Fabaluna",
		description: "Public-domain classics, retold for children and narrated aloud.",
		start_url: "/",
		display: "standalone",
		background_color: "#14110d",
		theme_color: "#ffffff",
		icons: [
			{ src: "/icon-192.png", sizes: "192x192", type: "image/png" },
			{ src: "/icon-512.png", sizes: "512x512", type: "image/png" },
			{
				src: "/icon-maskable-512.png",
				sizes: "512x512",
				type: "image/png",
				purpose: "maskable",
			},
		],
	};
}
