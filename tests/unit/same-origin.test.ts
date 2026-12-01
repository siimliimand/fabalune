import { describe, expect, it } from "vitest";
import {
	configuredAuthUrl,
	isSameOriginRequest,
	refuseCrossOrigin,
} from "../../src/lib/auth/same-origin";

function post(
	headers: Record<string, string>,
	url = "https://fabaluna.com/api/favorites",
): Request {
	return new Request(url, { method: "POST", headers, body: "{}" });
}

describe("isSameOriginRequest", () => {
	it("accepts Sec-Fetch-Site: same-origin (fetch and sendBeacon)", () => {
		expect(
			isSameOriginRequest(
				post({ "sec-fetch-site": "same-origin", origin: "https://fabaluna.com" }),
			),
		).toBe(true);
	});

	it("refuses same-site, cross-site and none", () => {
		for (const site of ["same-site", "cross-site", "none"]) {
			expect(isSameOriginRequest(post({ "sec-fetch-site": site }))).toBe(false);
		}
	});

	it("falls back to Origin when Sec-Fetch-Site is absent", () => {
		expect(isSameOriginRequest(post({ origin: "https://fabaluna.com" }))).toBe(true);
		expect(isSameOriginRequest(post({ origin: "https://evil.example" }))).toBe(false);
		expect(isSameOriginRequest(post({ origin: "null" }))).toBe(false);
		expect(isSameOriginRequest(post({}))).toBe(false);
	});

	it("accepts the configured auth origin in the fallback", () => {
		const request = post({ origin: "https://www.fabaluna.com" }, "http://internal/api/listen");
		expect(isSameOriginRequest(request)).toBe(false);
		expect(isSameOriginRequest(request, ["https://www.fabaluna.com/"])).toBe(true);
		// Malformed configuration contributes nothing.
		expect(isSameOriginRequest(request, ["not a url", undefined])).toBe(false);
	});
});

describe("refuseCrossOrigin", () => {
	it("returns null for same-origin and a JSON 403 otherwise", async () => {
		expect(refuseCrossOrigin(post({ "sec-fetch-site": "same-origin" }))).toBeNull();
		const refused = refuseCrossOrigin(post({ "sec-fetch-site": "cross-site" }));
		expect(refused?.status).toBe(403);
		expect(await refused?.json()).toEqual({ error: "cross-origin request refused" });
	});

	it("reads BETTER_AUTH_URL off an env object", () => {
		expect(configuredAuthUrl({ BETTER_AUTH_URL: "https://fabaluna.com" })).toBe(
			"https://fabaluna.com",
		);
		expect(configuredAuthUrl({})).toBeUndefined();
	});
});
