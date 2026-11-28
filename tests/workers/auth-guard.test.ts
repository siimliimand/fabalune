/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { type AuthGuardDeps, handleAuthPost } from "../../src/lib/auth/route-guard";

/**
 * The auth route guard (add-free-accounts task 2.4) against Miniflare's
 * emulated AUTH_LIMITER binding — the real 30/60 s limiter — and a stub
 * auth handler that reports what reached it.
 */

const DUMMY_SECRET = "1x0000000000000000000000000000000AA";

/** A stub handler: answers 200 and echoes whether it was reached. */
function stubHandler(calls: Array<{ url: string; body: unknown }> = []) {
	return vi.fn(async (request: Request) => {
		let body: unknown = null;
		try {
			body = await request.json();
		} catch {
			body = null;
		}
		calls.push({ url: new URL(request.url).pathname, body });
		return new Response("reached", { status: 200 });
	});
}

function post(path: string, body?: unknown, ip = "203.0.113.1"): Request {
	return new Request(`https://fabaluna.com${path}`, {
		method: "POST",
		headers: { "content-type": "application/json", "cf-connecting-ip": ip },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

/** The real emulated binding from the test wrangler config (30/60 s simple). */
const realLimiter =
	(
		env as Cloudflare.Env & {
			AUTH_LIMITER?: { limit(i: { key: string }): Promise<{ success: boolean }> };
		}
	).AUTH_LIMITER ?? null;

describe("auth guard: rate limit (AUTH_LIMITER)", () => {
	it("passes requests through until the binding's 30/60 s budget is spent, then answers 429", async () => {
		// Isolated key so other tests (and files) never share this budget.
		const ip = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;
		const handler = stubHandler();
		const deps: AuthGuardDeps = { env: {}, limiter: realLimiter, handler };
		if (realLimiter === null) {
			throw new Error("the test wrangler config must declare the AUTH_LIMITER binding");
		}

		for (let i = 0; i < 30; i += 1) {
			const response = await handleAuthPost(post("/api/auth/sign-out", { x: 1 }, ip), deps);
			expect(response.status, `request ${i + 1}`).toBe(200);
		}
		const refused = await handleAuthPost(post("/api/auth/sign-out", { x: 1 }, ip), deps);
		expect(refused.status).toBe(429);
		expect(handler).toHaveBeenCalledTimes(30); // the 31st never reached auth
		expect(refused.headers.get("retry-after")).toBe("60");
	});

	it("skips the limiter entirely when the binding is absent (fail-open off-production)", async () => {
		const handler = stubHandler();
		const deps: AuthGuardDeps = { env: {}, limiter: null, handler };
		for (let i = 0; i < 35; i += 1) {
			const response = await handleAuthPost(post("/api/auth/sign-out", {}, "198.51.100.7"), deps);
			expect(response.status).toBe(200);
		}
		expect(handler).toHaveBeenCalledTimes(35);
	});

	it("skips the limiter in development even with the binding present", async () => {
		const handler = stubHandler();
		const spyLimiter = { limit: vi.fn(async () => ({ success: false })) };
		const deps: AuthGuardDeps = {
			env: { NEXTJS_ENV: "development" },
			limiter: spyLimiter,
			handler,
		};
		const response = await handleAuthPost(post("/api/auth/sign-out", {}), deps);
		expect(response.status).toBe(200);
		expect(spyLimiter.limit).not.toHaveBeenCalled();
	});

	it("keys the budget per IP: another IP still passes after one is exhausted", async () => {
		const handler = stubHandler();
		const deps: AuthGuardDeps = { env: {}, limiter: realLimiter, handler };
		// Exhaust one IP with its own 30 + 1.
		for (let i = 0; i < 31; i += 1) {
			await handleAuthPost(post("/api/auth/sign-out", {}, "198.51.100.50"), deps);
		}
		// A different IP flows.
		const fresh = await handleAuthPost(post("/api/auth/sign-out", {}, "198.51.100.51"), deps);
		expect(fresh.status).toBe(200);
	});
});

describe("auth guard: the Turnstile gate", () => {
	it("refuses a magic-link POST without a token (400) — better-auth never runs", async () => {
		const handler = stubHandler();
		const deps: AuthGuardDeps = {
			env: { TURNSTILE_SECRET_KEY: DUMMY_SECRET },
			limiter: null,
			handler,
		};
		const response = await handleAuthPost(
			post("/api/auth/sign-in/magic-link", { email: "a@b.c" }),
			deps,
		);
		expect(response.status).toBe(400);
		expect(handler).not.toHaveBeenCalled();
	});

	it("refuses the send when no secret is configured outside development (fail-closed)", async () => {
		const handler = stubHandler();
		const deps: AuthGuardDeps = { env: {}, limiter: null, handler };
		const response = await handleAuthPost(
			post("/api/auth/sign-in/magic-link", { email: "a@b.c", turnstileToken: "tok" }),
			deps,
		);
		expect(response.status).toBe(400);
		expect(handler).not.toHaveBeenCalled();
	});

	it("verifies the token server-side, strips it, and forwards the body", async () => {
		const calls: Array<{ url: string; body: unknown }> = [];
		const handler = stubHandler(calls);
		const fetchImpl = vi.fn(
			async () => new Response(JSON.stringify({ success: true }), { status: 200 }),
		);
		const deps: AuthGuardDeps = {
			env: { TURNSTILE_SECRET_KEY: DUMMY_SECRET },
			limiter: null,
			handler,
			fetchImpl,
		};
		const response = await handleAuthPost(
			post("/api/auth/sign-in/magic-link", {
				email: "a@b.c",
				callbackURL: "/en/account",
				turnstileToken: "tok-123",
			}),
			deps,
		);
		expect(response.status).toBe(200);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
		expect(handler).toHaveBeenCalledTimes(1);
		// The stub parsed the forwarded request's body itself (a body can be
		// read once) and recorded it in `calls`.
		const body = calls[0].body as Record<string, unknown>;
		expect(body.email).toBe("a@b.c");
		expect(body.callbackURL).toBe("/en/account");
		expect(body.turnstileToken).toBeUndefined();
	});

	it("refuses a failed challenge (siteverify success:false) with 400", async () => {
		const handler = stubHandler();
		const deps: AuthGuardDeps = {
			env: { TURNSTILE_SECRET_KEY: DUMMY_SECRET },
			limiter: null,
			handler,
			fetchImpl: async () => new Response(JSON.stringify({ success: false }), { status: 200 }),
		};
		const response = await handleAuthPost(
			post("/api/auth/sign-in/social", { provider: "google", turnstileToken: "bad" }),
			deps,
		);
		expect(response.status).toBe(400);
		expect(handler).not.toHaveBeenCalled();
	});

	it("skips the whole gate in development (offline `next dev` works)", async () => {
		const handler = stubHandler();
		const deps: AuthGuardDeps = { env: { NEXTJS_ENV: "development" }, limiter: null, handler };
		const response = await handleAuthPost(
			post("/api/auth/sign-in/magic-link", { email: "a@b.c" }),
			deps,
		);
		expect(response.status).toBe(200);
		expect(handler).toHaveBeenCalledTimes(1);
	});

	it("leaves non-protected auth POSTs (sign-out) untouched", async () => {
		const handler = stubHandler();
		const deps: AuthGuardDeps = { env: {}, limiter: null, handler };
		const response = await handleAuthPost(post("/api/auth/sign-out", {}), deps);
		expect(response.status).toBe(200);
		expect(handler).toHaveBeenCalledTimes(1);
	});

	it("answers 400 on an unreadable body of a protected path", async () => {
		const handler = stubHandler();
		const request = new Request("https://fabaluna.com/api/auth/sign-in/magic-link", {
			method: "POST",
			headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" },
			body: "not json",
		});
		const deps: AuthGuardDeps = {
			env: { TURNSTILE_SECRET_KEY: DUMMY_SECRET },
			limiter: null,
			handler,
		};
		const response = await handleAuthPost(request, deps);
		expect(response.status).toBe(400);
		expect(handler).not.toHaveBeenCalled();
	});
});
