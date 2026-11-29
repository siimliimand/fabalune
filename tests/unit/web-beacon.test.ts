import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnalyticsBeacon } from "../../src/components/analytics/AnalyticsBeacon";

// Pure server component: the absence default is THE posture (launch-free-mvp
// design decision 5 — no token, no script tag, no third-party request), so it
// is pinned at the component level and mirrored in e2e (pages.spec.ts).
// createElement rather than JSX: the unit glob is *.test.ts (no JSX
// transform in plain .ts).
const markup = (props: { token?: string }) =>
	renderToStaticMarkup(createElement(AnalyticsBeacon, props));

describe("AnalyticsBeacon", () => {
	it("renders nothing without a token (the pinned default)", () => {
		expect(markup({})).toBe("");
		expect(markup({ token: undefined })).toBe("");
		expect(markup({ token: "" })).toBe("");
	});

	it("renders Cloudflare's deferred loader with the token as the JSON payload", () => {
		const html = markup({ token: "cf-token-123" });
		expect(html).toContain("<script");
		expect(html).toContain("defer");
		expect(html).toContain('src="https://static.cloudflareinsights.com/beacon.min.js"');
		expect(html).toContain("crossorigin");
		// The payload attribute carries the token as JSON; React escapes the
		// quotes into valid HTML attributes.
		expect(html).toContain("data-cf-beacon");
		expect(html).toContain("cf-token-123");
		// Exactly one tag, and nothing else — the only client-side script of
		// its kind the site is allowed to carry (plan §7.8).
		expect(html.match(/<script/g) ?? []).toHaveLength(1);
	});
});
