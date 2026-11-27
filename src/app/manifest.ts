import type { MetadataRoute } from "next";

/**
 * The web app manifest (add-audio-player task 3.1, design decision 8): the
 * site installs to a home screen with manifest + HTTPS alone — no service
 * worker (Chrome dropped the requirement; offline episodes belong to
 * `add-paid-streaming`, C15, the right moment to introduce a caching layer).
 *
 * Per the bundled manifest/progressive-web-apps guides. `start_url` is the
 * root language chooser (the chooser spec: the visitor picks); icons are the
 * favicon-derived PNGs in public/ (192/512 plus a maskable variant).
 */
export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "Fabaluna — classic stories for children, told aloud",
		short_name: "Fabaluna",
		description: "Public-domain classics, retold for children and narrated aloud.",
		start_url: "/",
		display: "standalone",
		background_color: "#ffffff",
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
