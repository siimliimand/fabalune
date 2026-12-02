import { describe, expect, it } from "vitest";
import { canonicalHostRedirect } from "../../src/lib/host-redirect";

const prod = { DEPLOYMENT_ENV: "production", SITE_URL: "https://fabaluna.com" };
const req = (url: string) => new Request(url);

describe("canonicalHostRedirect", () => {
	it("redirects production's workers.dev host permanently, keeping path and query", () => {
		const response = canonicalHostRedirect(
			req("https://fabaluna-web.example.workers.dev/en/stories/x?a=1"),
			prod,
		);
		expect(response?.status).toBe(301);
		expect(response?.headers.get("location")).toBe("https://fabaluna.com/en/stories/x?a=1");
	});

	it("leaves the provider callbacks on the alternate host alone", () => {
		for (const path of ["/api/webhooks/paddle", "/api/auth/callback/google"]) {
			expect(
				canonicalHostRedirect(req(`https://fabaluna-web.example.workers.dev${path}`), prod),
			).toBeNull();
		}
	});

	it("does nothing on the canonical host, on staging or without a canonical origin", () => {
		expect(canonicalHostRedirect(req("https://fabaluna.com/en"), prod)).toBeNull();
		expect(
			canonicalHostRedirect(req("https://x.workers.dev/en"), {
				...prod,
				DEPLOYMENT_ENV: "staging",
			}),
		).toBeNull();
		expect(
			canonicalHostRedirect(req("https://x.workers.dev/en"), { DEPLOYMENT_ENV: "production" }),
		).toBeNull();
		expect(
			canonicalHostRedirect(req("https://x.workers.dev/en"), { ...prod, SITE_URL: "not a url" }),
		).toBeNull();
	});
});
