import { afterEach, describe, expect, it, vi } from "vitest";
import { createDigestSender } from "../../src/lib/email/resend";
import type { OutboundEmail } from "../../src/lib/email/weekly";

const MESSAGE: OutboundEmail = {
	to: "reader@example.com",
	subject: "2 new stories this week — Fabaluna",
	html: "<p>hi</p>",
	text: "hi",
	headers: {
		"List-Unsubscribe": "<https://fabaluna.com/en/unsubscribe?token=x>",
		"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
	},
};

afterEach(() => {
	vi.restoreAllMocks();
});

describe("createDigestSender (task 2.4, the magic-link discipline)", () => {
	it("sends through the Resend HTTP API with Bearer auth and the message fields", async () => {
		const fetchFn = vi.fn(async () => new Response("{}", { status: 202 }));
		const sender = createDigestSender(
			{ RESEND_API_KEY: "re_123", EMAIL_FROM: "Fabaluna <stories@fabaluna.com>" },
			{ fetchFn: fetchFn as unknown as typeof fetch },
		);
		await sender(MESSAGE);

		expect(fetchFn).toHaveBeenCalledOnce();
		const [url, init] = fetchFn.mock.calls[0] as unknown as [
			string,
			{ method: string; headers: Record<string, string>; body: string },
		];
		expect(url).toBe("https://api.resend.com/emails");
		expect(init.method).toBe("POST");
		expect(init.headers.Authorization).toBe("Bearer re_123");
		const body = JSON.parse(init.body) as Record<string, unknown>;
		expect(body.from).toBe("Fabaluna <stories@fabaluna.com>");
		expect(body.to).toBe(MESSAGE.to);
		expect(body.subject).toBe(MESSAGE.subject);
		expect(body.html).toBe(MESSAGE.html);
		expect(body.text).toBe(MESSAGE.text);
		// The one-click headers ride the send.
		expect(body.headers).toEqual(MESSAGE.headers);
	});

	it("throws on a Resend refusal with the status and detail", async () => {
		const fetchFn = vi.fn(async () => new Response('{"message":"nope"}', { status: 422 }));
		const sender = createDigestSender(
			{ RESEND_API_KEY: "re_123", EMAIL_FROM: "f" },
			{ fetchFn: fetchFn as unknown as typeof fetch },
		);
		await expect(sender(MESSAGE)).rejects.toThrow(/HTTP 422.*nope/s);
	});

	it("logs instead of sending in development", async () => {
		const fetchFn = vi.fn();
		const info = vi.fn();
		const sender = createDigestSender(
			{ NEXTJS_ENV: "development" },
			{ fetchFn: fetchFn as unknown as typeof fetch, log: { error: () => {}, info } },
		);
		await sender(MESSAGE);
		expect(fetchFn).not.toHaveBeenCalled();
		expect(info).toHaveBeenCalledWith(expect.stringContaining("dev mode"));
	});

	it("fails loudly on missing configuration outside development", async () => {
		const fetchFn = vi.fn();
		const sender = createDigestSender(
			{ EMAIL_FROM: "f" },
			{ fetchFn: fetchFn as unknown as typeof fetch },
		);
		await expect(sender(MESSAGE)).rejects.toThrow(/RESEND_API_KEY is not set/);
		expect(fetchFn).not.toHaveBeenCalled();

		const noFrom = createDigestSender(
			{ RESEND_API_KEY: "re_123" },
			{ fetchFn: fetchFn as unknown as typeof fetch },
		);
		await expect(noFrom(MESSAGE)).rejects.toThrow(/EMAIL_FROM is not set/);
	});
});
