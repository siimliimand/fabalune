import { afterEach, describe, expect, it, vi } from "vitest";
import { createMagicLinkSender } from "../../src/lib/auth/magic-link";

// Only the bindings the sender reads; the rest of CloudflareEnv (R2, D1, …)
// is irrelevant to it, so the tests pass a narrow stub instead of a full env.
type SenderEnv = {
	NEXTJS_ENV?: string;
	AUTH_ALLOWED_EMAILS?: string;
	RESEND_API_KEY?: string;
	EMAIL_FROM?: string;
};

const ALLOWED = "dev@example.com";
const VERIFY_URL = "https://fabaluna.com/api/auth/magic-link/verify?token=t";

// NEXTJS_ENV defaults to "production" so tests exercise the real-send branch
// unless a test says otherwise; undefined simulates the binding being unset.
function makeEnv(overrides: SenderEnv = {}): CloudflareEnv {
	return {
		NEXTJS_ENV: "production",
		AUTH_ALLOWED_EMAILS: ALLOWED,
		...overrides,
	} as CloudflareEnv;
}

function stubFetch(): ReturnType<typeof vi.fn> {
	const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("createMagicLinkSender", () => {
	it("returns without calling fetch for a non-allowlisted address while configured", async () => {
		const fetchMock = stubFetch();
		const send = createMagicLinkSender(makeEnv());
		// Refusal is silent by design (see magic-link.ts): resolves, no throw,
		// and — critically — no email request ever leaves the worker.
		await expect(
			send({ email: "stranger@example.com", url: VERIFY_URL, token: "t" }),
		).resolves.toBeUndefined();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("SENDS for a stranger when no allowlist is configured — the launch posture", async () => {
		// Open sign-in at launch (launch-free-mvp): with AUTH_ALLOWED_EMAILS
		// absent the gate passes every address, so a stranger's magic link
		// really leaves the worker. The env carries Resend credentials so the
		// real-send branch is what runs.
		const fetchMock = stubFetch();
		const send = createMagicLinkSender(
			makeEnv({
				AUTH_ALLOWED_EMAILS: undefined,
				RESEND_API_KEY: "re_test_key",
				EMAIL_FROM: "Fabaluna <sign-in@fabaluna.com>",
			}),
		);
		await send({ email: "stranger@example.com", url: VERIFY_URL, token: "t" });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
		const body = JSON.parse(init.body as string) as {
			to: string;
		};
		expect(body.to).toBe("stranger@example.com");
	});

	it("matches the allowlist case-insensitively (uppercase list, lowercase email)", async () => {
		const fetchMock = stubFetch();
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const send = createMagicLinkSender(
			makeEnv({ NEXTJS_ENV: "development", AUTH_ALLOWED_EMAILS: "DEV@EXAMPLE.COM" }),
		);
		// Getting past the gate shows in the dev branch: the link is logged.
		await send({ email: ALLOWED, url: VERIFY_URL, token: "t" });
		expect(logSpy).toHaveBeenCalledWith(expect.stringContaining(VERIFY_URL));
		// The recipient address never reaches the log (harden-review-findings 2.6).
		expect(logSpy).not.toHaveBeenCalledWith(expect.stringContaining(ALLOWED));
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("logs the link instead of fetching in development", async () => {
		const fetchMock = stubFetch();
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const send = createMagicLinkSender(makeEnv({ NEXTJS_ENV: "development" }));
		await send({ email: ALLOWED, url: VERIFY_URL, token: "t" });
		expect(fetchMock).not.toHaveBeenCalled();
		expect(logSpy).toHaveBeenCalledTimes(1);
		expect(logSpy.mock.calls[0]?.[0]).toContain(VERIFY_URL);
	});

	it("sends through the Resend HTTP API in production", async () => {
		const fetchMock = stubFetch();
		const send = createMagicLinkSender(
			makeEnv({ RESEND_API_KEY: "re_test_key", EMAIL_FROM: "Fabaluna <sign-in@fabaluna.com>" }),
		);
		await send({ email: ALLOWED, url: VERIFY_URL, token: "t" });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.resend.com/emails");
		const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
		expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test_key");
		const body = JSON.parse(init.body as string) as {
			from: string;
			to: string;
			html: string;
			text: string;
		};
		expect(body.to).toBe(ALLOWED);
		expect(body.from).toBe("Fabaluna <sign-in@fabaluna.com>");
		expect(body.html).toContain(VERIFY_URL);
		expect(body.text).toContain(VERIFY_URL);
	});

	it("throws naming the missing binding when RESEND_API_KEY is unset in production", async () => {
		const fetchMock = stubFetch();
		const send = createMagicLinkSender(
			makeEnv({ NEXTJS_ENV: undefined, EMAIL_FROM: "Fabaluna <sign-in@fabaluna.com>" }),
		);
		await expect(send({ email: ALLOWED, url: VERIFY_URL, token: "t" })).rejects.toThrow(
			/RESEND_API_KEY/,
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("throws naming the missing binding when EMAIL_FROM is unset in production", async () => {
		const fetchMock = stubFetch();
		const send = createMagicLinkSender(makeEnv({ RESEND_API_KEY: "re_test_key" }));
		await expect(send({ email: ALLOWED, url: VERIFY_URL, token: "t" })).rejects.toThrow(
			/EMAIL_FROM/,
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("escapes the url for HTML contexts before sending", async () => {
		const fetchMock = stubFetch();
		const send = createMagicLinkSender(
			makeEnv({ RESEND_API_KEY: "re_test_key", EMAIL_FROM: "Fabaluna <sign-in@fabaluna.com>" }),
		);
		// The url echoes the client-supplied callbackURL, so hostile characters
		// must reach Resend already escaped (escapeHtml), never raw.
		const hostileUrl = `https://fabaluna.com/verify?cb=${encodeURIComponent("x")}&token=a"b<c>d&e`;
		await send({ email: ALLOWED, url: hostileUrl, token: "t" });
		const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
		const body = JSON.parse(init.body as string) as {
			html: string;
		};
		expect(body.html).not.toContain(hostileUrl);
		expect(body.html).toContain("&quot;");
		expect(body.html).toContain("&lt;");
		expect(body.html).toContain("&gt;");
		expect(body.html).toContain("&amp;");
	});
});
