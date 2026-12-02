/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it, vi } from "vitest";

// The route's wiring, driven through its exported POST with a stubbed
// request context and a REAL Paddle signature (same HMAC as the adapter).
const SECRET = "pdl_ntfset_00test-fixture-only-not-a-real-secret";
vi.mock("@opennextjs/cloudflare", () => ({
	getCloudflareContext: () => ({ env: { PADDLE_WEBHOOK_SECRET: SECRET } }),
}));

const { POST } = await import("../../src/app/api/webhooks/[provider]/route");

async function sign(timestamp: string, rawBody: string, secret = SECRET): Promise<string> {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}:${rawBody}`));
	return [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function deliver(provider: string, rawBody: string, secret = SECRET): Promise<Response> {
	// Paddle's tolerance is 5 s, so sign "now".
	const ts = String(Math.floor(Date.now() / 1000));
	return POST(
		new Request(`https://fabaluna.test/api/webhooks/${provider}`, {
			method: "POST",
			headers: { "paddle-signature": `ts=${ts};h1=${await sign(ts, rawBody, secret)}` },
			body: rawBody,
		}),
		{ params: Promise.resolve({ provider }) },
	);
}

describe("POST /api/webhooks/[provider]", () => {
	it("404 for an unknown provider", async () => {
		const response = await deliver("stripe", "{}");
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: "unknown provider" });
	});

	it("401 for a signature made with another secret", async () => {
		const response = await deliver("paddle", '{"event_id":"e"}', "another-secret");
		expect(response.status).toBe(401);
		expect(await response.json()).toEqual({ error: "invalid signature" });
	});

	it("401 for a missing signature header", async () => {
		const response = await POST(
			new Request("https://fabaluna.test/api/webhooks/paddle", { method: "POST", body: "{}" }),
			{ params: Promise.resolve({ provider: "paddle" }) },
		);
		expect(response.status).toBe(401);
	});

	it("200 { result: rejected } for a signed payload that fails the schema", async () => {
		const spy = vi.spyOn(console, "error").mockImplementation(() => {});
		const response = await deliver("paddle", '{"unexpected":"shape"}');
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true, result: "rejected" });
		spy.mockRestore();
	});
});
