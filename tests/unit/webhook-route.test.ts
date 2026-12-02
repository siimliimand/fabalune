import { beforeEach, describe, expect, it, vi } from "vitest";

// The webhook route with its collaborators mocked: the body cap must answer
// 413 BEFORE anything else (no provider lookup, no signature work).
const verifyWebhook = vi.fn(async () => true);
const createBillingProvider = vi.fn((_id: string, _opts: unknown): unknown => ({
	verifyWebhook,
	parseEvent: () => {
		throw new Error("not reached");
	},
}));
vi.mock("@opennextjs/cloudflare", () => ({
	getCloudflareContext: () => ({ env: { PADDLE_WEBHOOK_SECRET: "s" } }),
}));
vi.mock("@/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/billing/process", () => ({ processBillingEvent: vi.fn() }));
vi.mock("@/lib/billing/registry", () => ({ createBillingProvider }));
vi.mock("@/lib/billing/paddle", () => ({}));

const { POST } = await import("../../src/app/api/webhooks/[provider]/route");

const ctx = { params: Promise.resolve({ provider: "paddle" }) };
const LIMIT = 256 * 1024;

function req(body: string, headers: Record<string, string> = {}): Request {
	return new Request("https://x.test/api/webhooks/paddle", { method: "POST", body, headers });
}

beforeEach(() => {
	verifyWebhook.mockClear();
	createBillingProvider.mockClear();
});

describe("POST /api/webhooks/[provider] body cap", () => {
	it("413 when Content-Length declares more than 256 KB", async () => {
		const response = await POST(req("x", { "content-length": String(LIMIT + 1) }), ctx);
		expect(response.status).toBe(413);
		expect(createBillingProvider).not.toHaveBeenCalled();
	});

	it("413 when the streamed body exceeds 256 KB without an honest header", async () => {
		const response = await POST(req("x".repeat(LIMIT + 1)), ctx);
		expect(response.status).toBe(413);
		expect(verifyWebhook).not.toHaveBeenCalled();
	});

	it("a body at the cap still reaches signature verification", async () => {
		verifyWebhook.mockResolvedValueOnce(false);
		const response = await POST(req("x".repeat(LIMIT)), ctx);
		expect(response.status).toBe(401);
		expect(verifyWebhook).toHaveBeenCalledTimes(1);
	});

	it("404 for an unknown provider is unchanged", async () => {
		createBillingProvider.mockReturnValueOnce(undefined);
		const response = await POST(req("{}"), { params: Promise.resolve({ provider: "nope" }) });
		expect(response.status).toBe(404);
	});
});
