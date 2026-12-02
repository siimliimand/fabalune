import { describe, expect, it, vi } from "vitest";
import {
	isTurnstileTestSecret,
	TURNSTILE_PROTECTED_PATHS,
	TURNSTILE_VERIFY_URL,
	turnstileDecision,
	verifyTurnstile,
} from "../../src/lib/auth/turnstile";

const DUMMY_SECRET = "1x0000000000000000000000000000000AA";
const TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

/** An ok siteverify answer. */
function siteverifyBody(success: boolean): Response {
	return new Response(
		JSON.stringify({ success, "error-codes": success ? [] : ["invalid-input-response"] }),
		{
			status: 200,
			headers: { "content-type": "application/json" },
		},
	);
}

describe("turnstileDecision", () => {
	it("skips entirely in development, with or without secret or token", () => {
		const env = { NEXTJS_ENV: "development" };
		expect(turnstileDecision(env, undefined)).toEqual({ action: "skip" });
		expect(turnstileDecision(env, TOKEN)).toEqual({ action: "skip" });
		expect(
			turnstileDecision(
				{ NEXTJS_ENV: "development", TURNSTILE_SECRET_KEY: DUMMY_SECRET },
				undefined,
			),
		).toEqual({
			action: "skip",
		});
	});

	it("refuses a missing, empty or oversized token outside development", () => {
		const env = { TURNSTILE_SECRET_KEY: DUMMY_SECRET };
		for (const token of [undefined, null, "", 42, "x".repeat(2049)]) {
			const decision = turnstileDecision(env, token);
			expect(decision.action).toBe("refuse");
		}
	});

	it("refuses when no secret is configured outside development (fail-closed)", () => {
		for (const env of [{}, { NEXTJS_ENV: "production" }, { TURNSTILE_SECRET_KEY: "" }]) {
			const decision = turnstileDecision(env, TOKEN);
			expect(decision.action).toBe("refuse");
		}
	});

	it("verifies when a secret and a token are present outside development", () => {
		const decision = turnstileDecision({ TURNSTILE_SECRET_KEY: DUMMY_SECRET }, TOKEN);
		expect(decision).toEqual({ action: "verify", secret: DUMMY_SECRET });
	});
});

describe("verifyTurnstile", () => {
	it("posts the secret, token and ip to siteverify as form data", async () => {
		const fetchImpl = vi.fn(async () => siteverifyBody(true));
		const ok = await verifyTurnstile({
			secret: DUMMY_SECRET,
			token: TOKEN,
			ip: "203.0.113.9",
			fetchImpl,
		});
		expect(ok).toBe(true);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe(TURNSTILE_VERIFY_URL);
		expect(init.method).toBe("POST");
		const form = init.body as FormData;
		expect(form.get("secret")).toBe(DUMMY_SECRET);
		expect(form.get("response")).toBe(TOKEN);
		expect(form.get("remoteip")).toBe("203.0.113.9");
	});

	it("accepts only an explicit success:true", async () => {
		for (const body of [{ success: true }, { success: false }, {}, { success: "true" }, "yes"]) {
			const fetchImpl = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
			const expected = (body as { success?: unknown }).success === true;
			expect(await verifyTurnstile({ secret: "s", token: "t", fetchImpl })).toBe(expected);
		}
	});

	it("fails closed on a non-200 siteverify answer", async () => {
		const fetchImpl = vi.fn(async () => new Response("nope", { status: 503 }));
		expect(await verifyTurnstile({ secret: "s", token: "t", fetchImpl })).toBe(false);
	});

	it("fails closed on a network error and on an unreadable body", async () => {
		const networkError = vi.fn(async () => {
			throw new Error("offline");
		});
		expect(await verifyTurnstile({ secret: "s", token: "t", fetchImpl: networkError })).toBe(false);
		const badJson = vi.fn(async () => new Response("<html>", { status: 200 }));
		expect(await verifyTurnstile({ secret: "s", token: "t", fetchImpl: badJson })).toBe(false);
	});

	it("never touches the real network when the fetch is injected", async () => {
		// The tests above already inject; this pins the default-off property in
		// one place: with a fetch stub that asserts it IS the injected one.
		const fetchImpl = vi.fn(async () => siteverifyBody(true));
		await verifyTurnstile({ secret: "s", token: "t", fetchImpl });
		expect(fetchImpl).toHaveBeenCalled();
	});
});

describe("TURNSTILE_PROTECTED_PATHS", () => {
	it("covers exactly the two sign-in send paths", () => {
		expect(TURNSTILE_PROTECTED_PATHS).toEqual([
			"/api/auth/sign-in/magic-link",
			"/api/auth/sign-in/social",
		]);
	});
});

describe("verifyTurnstile hostname binding (harden-review-findings 2.5)", () => {
	const withHostname = (hostname: string) =>
		vi.fn(
			async () =>
				new Response(JSON.stringify({ success: true, "error-codes": [], hostname }), {
					status: 200,
				}),
		);
	const REAL_SECRET = "0x4AAAAAAAreal-secret-value";

	it("accepts a matching hostname (case-insensitively)", async () => {
		const fetchImpl = withHostname("Fabaluna.com");
		expect(
			await verifyTurnstile({
				secret: REAL_SECRET,
				token: TOKEN,
				fetchImpl,
				expectedHostname: "fabaluna.com",
			}),
		).toBe(true);
	});

	it("fails closed on a hostname mismatch with a real secret", async () => {
		const fetchImpl = withHostname("evil.example");
		expect(
			await verifyTurnstile({
				secret: REAL_SECRET,
				token: TOKEN,
				fetchImpl,
				expectedHostname: "fabaluna.com",
			}),
		).toBe(false);
	});

	it("skips the check for Cloudflare's documented test secrets (answers say example.com)", async () => {
		const fetchImpl = withHostname("example.com");
		expect(
			await verifyTurnstile({
				secret: DUMMY_SECRET,
				token: TOKEN,
				fetchImpl,
				expectedHostname: "staging.fabaluna.com",
			}),
		).toBe(true);
		expect(isTurnstileTestSecret(DUMMY_SECRET)).toBe(true);
		expect(isTurnstileTestSecret(REAL_SECRET)).toBe(false);
	});

	it("fails closed when siteverify names no (or a non-string) hostname with a real secret", async () => {
		for (const body of [
			{ success: true },
			{ success: true, hostname: 42 },
			{ success: true, hostname: null },
		]) {
			expect(
				await verifyTurnstile({
					secret: REAL_SECRET,
					token: TOKEN,
					fetchImpl: vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
					expectedHostname: "fabaluna.com",
				}),
			).toBe(false);
		}
	});

	it("still passes a missing hostname with a test secret, or when none is expected", async () => {
		expect(
			await verifyTurnstile({
				secret: DUMMY_SECRET,
				token: TOKEN,
				fetchImpl: vi.fn(async () => siteverifyBody(true)),
				expectedHostname: "fabaluna.com",
			}),
		).toBe(true);
		expect(
			await verifyTurnstile({ secret: REAL_SECRET, token: TOKEN, fetchImpl: withHostname("x.y") }),
		).toBe(true);
		expect(
			await verifyTurnstile({
				secret: REAL_SECRET,
				token: TOKEN,
				fetchImpl: vi.fn(async () => siteverifyBody(true)),
			}),
		).toBe(true);
	});
});
