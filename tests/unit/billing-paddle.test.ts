import { describe, expect, it } from "vitest";
import {
	createPaddleProvider,
	paddleProvider,
	parseSignatureHeader,
	verifyWebhookWith,
} from "../../src/lib/billing/paddle";
import {
	createBillingProvider,
	getBillingProvider,
	registerBillingProvider,
} from "../../src/lib/billing/registry";
import type { BillingProvider } from "../../src/lib/billing/types";

// The tests build signatures with the same Web Crypto HMAC the adapter uses,
// so they are self-contained: no fixture files, no SDK. The secret is shaped
// like a real Paddle notification secret but is a test fixture, never a
// credential that existed anywhere.
const SECRET = "pdl_ntfset_00test-fixture-only-not-a-real-secret";
const NOW = 1_730_000_000_000; // fixed "now" in ms for deterministic tolerance tests
const TS = String(NOW / 1000); // the signed timestamp, exactly as it goes in the header
const RAW_BODY =
	'{"event_id":"evt_01hv8x2adt2hy58b2w89p4py4d","event_type":"subscription.created"}';

async function sign(secret: string, timestamp: string, rawBody: string): Promise<string> {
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

describe("verifyWebhookWith", () => {
	it("accepts a valid signature", async () => {
		const headers = new Headers({
			"Paddle-Signature": `ts=${TS};h1=${await sign(SECRET, TS, RAW_BODY)}`,
		});
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			true,
		);
	});

	it("is case-insensitive on the header name", async () => {
		const headers = new Headers({
			"paddle-signature": `ts=${TS};h1=${await sign(SECRET, TS, RAW_BODY)}`,
		});
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			true,
		);
	});

	it("rejects a tampered body", async () => {
		const headers = new Headers({
			"Paddle-Signature": `ts=${TS};h1=${await sign(SECRET, TS, RAW_BODY)}`,
		});
		const tampered = RAW_BODY.replace("created", "canceled");
		await expect(verifyWebhookWith(tampered, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			false,
		);
	});

	it("rejects a wrong secret", async () => {
		const headers = new Headers({
			"Paddle-Signature": `ts=${TS};h1=${await sign("another-secret", TS, RAW_BODY)}`,
		});
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			false,
		);
	});

	it("rejects a missing header", async () => {
		await expect(
			verifyWebhookWith(RAW_BODY, new Headers(), { secret: SECRET, now: NOW }),
		).resolves.toBe(false);
	});

	it.each([
		["empty string", ""],
		["plain garbage", "garbage"],
		["no ts", "h1=eb4d0dc8853be92b7f063b9f3ba5233eb920a09459b6e6b2c26705b4364db151"],
		["no h1", `ts=${TS}`],
		["empty h1", `ts=${TS};h1=`],
		["non-numeric ts", `ts=1h30;h1=${"a".repeat(64)}`],
		["non-hex h1", `ts=${TS};h1=${"z".repeat(64)}`],
		["no key=value pairs", ";;"],
	])("rejects a malformed header (%s)", async (_name, header) => {
		const headers = new Headers({ "Paddle-Signature": header });
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			false,
		);
	});

	it("rejects a timestamp older than the tolerance", async () => {
		const ts = String((NOW - 6_000) / 1000);
		const headers = new Headers({
			"Paddle-Signature": `ts=${ts};h1=${await sign(SECRET, ts, RAW_BODY)}`,
		});
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			false,
		);
	});

	it("accepts a timestamp exactly at the tolerance (past)", async () => {
		const ts = String((NOW - 5_000) / 1000);
		const headers = new Headers({
			"Paddle-Signature": `ts=${ts};h1=${await sign(SECRET, ts, RAW_BODY)}`,
		});
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			true,
		);
	});

	it("rejects a future timestamp beyond the tolerance", async () => {
		const ts = String((NOW + 6_000) / 1000);
		const headers = new Headers({
			"Paddle-Signature": `ts=${ts};h1=${await sign(SECRET, ts, RAW_BODY)}`,
		});
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			false,
		);
	});

	it("accepts a future timestamp exactly at the tolerance", async () => {
		const ts = String((NOW + 5_000) / 1000);
		const headers = new Headers({
			"Paddle-Signature": `ts=${ts};h1=${await sign(SECRET, ts, RAW_BODY)}`,
		});
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			true,
		);
	});

	it("honours a custom tolerance", async () => {
		// 30 s old: outside the 5 s default, inside a 60 s tolerance.
		const ts = String((NOW - 30_000) / 1000);
		const headers = new Headers({
			"Paddle-Signature": `ts=${ts};h1=${await sign(SECRET, ts, RAW_BODY)}`,
		});
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			false,
		);
		await expect(
			verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW, toleranceMs: 60_000 }),
		).resolves.toBe(true);
	});

	it("accepts any of several h1 signatures (secret rotation)", async () => {
		const stale = "ff".repeat(32); // e.g. the previous secret's signature, still listed
		const good = await sign(SECRET, TS, RAW_BODY);
		const headers = new Headers({ "Paddle-Signature": `ts=${TS};h1=${stale};h1=${good}` });
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			true,
		);
	});

	it("rejects when no signature matches (rotation with a wrong secret)", async () => {
		const stale = "ff".repeat(32);
		const wrong = await sign("another-secret", TS, RAW_BODY);
		const headers = new Headers({ "Paddle-Signature": `ts=${TS};h1=${stale};h1=${wrong}` });
		await expect(verifyWebhookWith(RAW_BODY, headers, { secret: SECRET, now: NOW })).resolves.toBe(
			false,
		);
	});

	it("fails closed without a configured secret", async () => {
		// A perfectly valid signature, but the provider has no secret to check
		// against: verification must never pass.
		const headers = new Headers({
			"Paddle-Signature": `ts=${TS};h1=${await sign(SECRET, TS, RAW_BODY)}`,
		});
		await expect(
			verifyWebhookWith(RAW_BODY, headers, { secret: undefined, now: NOW }),
		).resolves.toBe(false);
	});
});

describe("parseSignatureHeader", () => {
	it("parses ts and h1", () => {
		expect(parseSignatureHeader("ts=1671552777;h1=eb4d0dc8")).toEqual({
			timestamp: "1671552777",
			signatures: ["eb4d0dc8"],
		});
	});

	it("is lenient about whitespace", () => {
		expect(parseSignatureHeader("ts=1671552777 ; h1=eb4d0dc8")).toEqual({
			timestamp: "1671552777",
			signatures: ["eb4d0dc8"],
		});
	});

	it("collects multiple h1 values and ignores unknown keys", () => {
		expect(parseSignatureHeader("ts=1671552777;h2=whatever;h1=aa;h1=bb")).toEqual({
			timestamp: "1671552777",
			signatures: ["aa", "bb"],
		});
	});

	it("returns null without a usable ts or h1", () => {
		expect(parseSignatureHeader("h1=eb4d0dc8")).toBeNull();
		expect(parseSignatureHeader("ts=1671552777")).toBeNull();
		expect(parseSignatureHeader("ts=abc;h1=eb4d0dc8")).toBeNull();
		expect(parseSignatureHeader("")).toBeNull();
	});
});

describe("paddleProvider (module-registered, secret-less)", () => {
	it("is registered in the registry under 'paddle'", () => {
		expect(getBillingProvider("paddle")).toBe(paddleProvider);
		expect(getBillingProvider("paddle")?.id).toBe("paddle");
	});

	it("fails verification closed (no secret) even for a correctly signed request", async () => {
		const ts = String(Math.floor(Date.now() / 1000));
		const headers = new Headers({
			"Paddle-Signature": `ts=${ts};h1=${await sign(SECRET, ts, RAW_BODY)}`,
		});
		await expect(paddleProvider.verifyWebhook(RAW_BODY, headers)).resolves.toBe(false);
	});
});

describe("createPaddleProvider (per-request provider)", () => {
	it("verifies with its closure's secret and default tolerance", async () => {
		const provider = createPaddleProvider({ secret: SECRET });
		const ts = String(Math.floor(Date.now() / 1000));
		const headers = new Headers({
			"Paddle-Signature": `ts=${ts};h1=${await sign(SECRET, ts, RAW_BODY)}`,
		});
		await expect(provider.verifyWebhook(RAW_BODY, headers)).resolves.toBe(true);
	});

	it("honours the tolerance from its closure", async () => {
		const provider = createPaddleProvider({ secret: SECRET, toleranceMs: 60_000 });
		const ts = String(Math.floor(Date.now() / 1000) - 30); // 30 s old
		const headers = new Headers({
			"Paddle-Signature": `ts=${ts};h1=${await sign(SECRET, ts, RAW_BODY)}`,
		});
		await expect(provider.verifyWebhook(RAW_BODY, headers)).resolves.toBe(true);
	});

	it("parses events through the neutral interface", () => {
		const provider = createPaddleProvider({ secret: undefined });
		const event = provider.parseEvent(
			JSON.stringify({
				event_id: "evt_01hv97725sakkxq0yqdqef4m6p",
				event_type: "customer.updated",
				occurred_at: "2024-04-12T13:16:10.809640Z",
				data: { id: "ctm_01hv6y1jedq4p1n0yqn5ba3ky4" },
			}),
		);
		expect(event).toEqual({
			eventId: "evt_01hv97725sakkxq0yqdqef4m6p",
			type: "customer.updated",
			occurredAt: Date.parse("2024-04-12T13:16:10.809640Z"),
		});
	});
});

describe("registry", () => {
	it("returns undefined for providers nobody registered", () => {
		expect(getBillingProvider("stripe")).toBeUndefined();
		expect(getBillingProvider("../../etc/passwd")).toBeUndefined();
	});

	it("round-trips a registered provider", () => {
		const stub: BillingProvider = {
			id: "test-stub",
			verifyWebhook: () => Promise.resolve(true),
			parseEvent: (rawBody) => ({ eventId: rawBody, type: "", occurredAt: 0 }),
		};
		registerBillingProvider(stub);
		expect(getBillingProvider("test-stub")).toBe(stub);
	});

	it("builds a per-request paddle provider through createBillingProvider", async () => {
		const provider = createBillingProvider("paddle", { secret: SECRET });
		expect(provider?.id).toBe("paddle");
		const ts = String(Math.floor(Date.now() / 1000));
		const headers = new Headers({
			"Paddle-Signature": `ts=${ts};h1=${await sign(SECRET, ts, RAW_BODY)}`,
		});
		await expect(provider?.verifyWebhook(RAW_BODY, headers)).resolves.toBe(true);
	});

	it("returns undefined from createBillingProvider for unregistered factories", () => {
		expect(createBillingProvider("stripe", { secret: "x" })).toBeUndefined();
		expect(createBillingProvider("paddle")).toBeDefined(); // opts are optional
	});
});
