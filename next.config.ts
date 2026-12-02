import type { NextConfig } from "next";

// ---------------------------------------------------------------------------
// Indexing gate (design.md decision 13)
//
// ALLOW_INDEXING is read at BUILD TIME: headers() below is evaluated by
// `next build` (the result is baked into the routes manifest), and
// src/app/robots.ts is generated at build time too. A build without
// ALLOW_INDEXING=true therefore emits `X-Robots-Tag: noindex, nofollow` on
// every route and a disallow-all robots.txt, no matter what the runtime
// environment says — forgetting the configuration fails safe.
// Only `launch-free-mvp` sets the flag, and only for production.
// ---------------------------------------------------------------------------
const allowIndexing = process.env.ALLOW_INDEXING === "true";

// Media sources of the CSP (img-src / media-src), read at BUILD TIME like the
// indexing flag. Production sets CSP_MEDIA_ORIGINS="https://media.fabaluna.com"
// once the public bucket is served from the custom media domain (fix-site-
// review-findings design decision 3), which pins the exact host. Unset, it
// falls back to R2's public-access wildcard so a build without the variable
// still plays audio and shows covers (fails open for media, never for scripts).
// upgrade-insecure-requests only on the launch build: local and CI e2e runs
// serve plain http://localhost, where upgrading subresources would break them.
const upgradeInsecure = allowIndexing ? "; upgrade-insecure-requests" : "";
const mediaSources = process.env.CSP_MEDIA_ORIGINS?.trim() || "https://*.r2.dev";

// i18n request config lives beside the other lib modules (task 1.1); the
// explicit path keeps `src/i18n/` from sprouting at the default location.
import createNextIntlPlugin from "next-intl/plugin";
import { pageRouting } from "./src/lib/pages";

const withNextIntl = createNextIntlPlugin("./src/lib/i18n/request.ts");

const nextConfig: NextConfig = {
	// No `X-Powered-By: Next.js` fingerprint.
	poweredByHeader: false,
	// A complete 404 document for addresses outside every language
	// (src/app/global-not-found.tsx; fix-design-review-findings decision 2).
	experimental: { globalNotFound: true },
	// Localized static page addresses (src/lib/pages.ts): `/de/impressum` is
	// served by the `imprint` page folder; the folder-named German address
	// redirects permanently to the localized one. Redirects run before
	// rewrites, and a rewrite is internal, so there is no loop.
	redirects() {
		return pageRouting().redirects;
	},
	rewrites() {
		return { beforeFiles: pageRouting().rewrites };
	},
	headers() {
		const headers: Array<{ key: string; value: string }> = [
			// HSTS: HTTPS-only for 1 year (>= the required 1 year minimum).
			// includeSubDomains also pins every subdomain of the serving host:
			// once a browser sees the header it refuses plain HTTP there until
			// max-age elapses, and the setting cannot be taken back without
			// waiting it out in each browser. Staging runs on *.workers.dev,
			// which is always HTTPS via Cloudflare and whose includeSubDomains
			// only covers subdomains of that preview host, so it is harmless
			// there. On production it requires every fabaluna.com subdomain to
			// serve valid TLS permanently. No `preload`: that implies
			// submitting to the Chromium HSTS preload list and is effectively
			// irreversible.
			{
				key: "Strict-Transport-Security",
				value: "max-age=31536000; includeSubDomains",
			},
			// Stop browsers from MIME-sniffing responses away from the declared
			// Content-Type (no default; always explicit).
			{ key: "X-Content-Type-Options", value: "nosniff" },
			// Cross-origin requests only leak the origin (never full URLs with
			// query strings); same-origin requests keep the full path.
			{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
			// The site needs none of these capabilities; deny them for everyone,
			// including first-party code.
			{
				key: "Permissions-Policy",
				value: "camera=(), microphone=(), geolocation=()",
			},
			// Isolate the browsing context group: a window opened by a
			// cross-origin page cannot keep a reference to ours.
			{ key: "Cross-Origin-Opener-Policy", value: "same-origin" },
			// Nonce-free CSP (decision 13): the App Router emits inline
			// <script> tags, so script-src needs 'unsafe-inline' — nonces are
			// forbidden on public pages because they disable ISR (AGENTS.md).
			// style-src 'unsafe-inline' because the App Router injects inline
			// styles. The meaningful protection comes from frame-ancestors
			// 'none' (no framing -> no clickjacking), object-src 'none' (no
			// plugin content), base-uri 'self' (no <base> hijacking),
			// form-action 'self' (no off-site form posts) and the restricted
			// img/media/connect sources: img-src data: for framework inline
			// images (e.g. blur placeholders, inline SVG favicons) plus
			// https://*.r2.dev for story covers, which are served from the R2
			// public bucket (add-story-covers; found live on staging 2026-12-02:
			// the cover <img> and the Media Session artwork were blocked);
			// media-src: 'self' for PAID audio (same-origin /api/stream from the
			// private bucket) plus https://*.r2.dev for FREE chapters — those
			// 302-redirect to the R2 public bucket (design decision 11,
			// PUBLIC_AUDIO_BASE_URL) and CSP re-evaluates every redirect URL
			// against media-src, so without the r2.dev entry the browser
			// blocks free playback entirely (found live on staging 2026-11-26:
			// paid played, free was silent). r2.dev is R2's official public
			// access domain; the bucket id differs per environment, hence the
			// single-label wildcard.
			// connect-src 'self' plus https://cloudflareinsights.com: the
			// cookieless Web Analytics beacon (launch-free-mvp design decision
			// 5) POSTs page views to cloudflareinsights.com, and script-src
			// loads its loader from static.cloudflareinsights.com. The HOSTS are
			// allowed unconditionally because CSP headers are baked at build
			// time while the beacon token is a runtime secret — the GATE is the
			// AnalyticsBeacon component, which renders no script tag (and no
			// request is ever made to these hosts) until the owner configures
			// the token. It is the only client-side analytics the site carries
			// (plan §7.8), cookieless by Cloudflare's design (plan §9).
			{
				key: "Content-Security-Policy",
				value: `default-src 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: ${mediaSources}; media-src 'self' ${mediaSources}; connect-src 'self' https://cloudflareinsights.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'${upgradeInsecure}`,
			},
		];

		// Fail safe: flag absent (or anything other than "true") -> block
		// indexing on every route.
		if (!allowIndexing) {
			headers.push({ key: "X-Robots-Tag", value: "noindex, nofollow" });
		}

		const rules: Array<{ source: string; headers: Array<{ key: string; value: string }> }> = [
			{ source: "/:path*", headers },
		];

		// The sign-in surface's CSP (add-free-accounts design decision 2):
		// the same policy plus the Turnstile hosts — script-src for the
		// api.js loader, frame-src for the widget iframe the script injects.
		// Scoped to /:lang/signin so every other route keeps the stricter
		// header untouched; when two rules match, Next.js applies both and
		// the LATER one wins for the same header key, so this entry must
		// come after the global rule.
		rules.push({
			source: "/:lang/signin",
			headers: [
				{
					key: "Content-Security-Policy",
					value: `default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: ${mediaSources}; media-src 'self' ${mediaSources}; connect-src 'self' https://cloudflareinsights.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'${upgradeInsecure}`,
				},
			],
		});

		// `/:path*` matches every route, including `/` itself; a bare source
		// "/" would only match the root path (patterns are anchored — see the
		// bundled headers.md path-matching rules).
		return rules;
	},
};

export default withNextIntl(nextConfig);

// Enable calling `getCloudflareContext()` in `next dev`.
// See https://opennext.js.org/cloudflare/bindings#local-access-to-bindings.
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

initOpenNextCloudflareForDev();
