import { describe, expect, it } from "vitest";
import {
	signUnsubscribeToken,
	unsubscribeKey,
	verifyUnsubscribeToken,
} from "../../src/lib/email/unsubscribe-token";

const KEY = "test-signing-key-not-real";
const KEY_2 = "another-signing-key";
const USER = "01JTST0000000000000000USER";

describe("unsubscribeKey", () => {
	it("prefers the dedicated secret and falls back to the auth secret", () => {
		expect(
			unsubscribeKey({ EMAIL_UNSUBSCRIBE_SECRET: "dedicated", BETTER_AUTH_SECRET: "auth" }),
		).toBe("dedicated");
		expect(unsubscribeKey({ BETTER_AUTH_SECRET: "auth" })).toBe("auth");
		expect(unsubscribeKey({})).toBe("");
	});
});

describe("sign/verify roundtrip", () => {
	it("roundtrips the user id", async () => {
		const token = await signUnsubscribeToken(USER, KEY);
		expect(token).toContain(".");
		expect(await verifyUnsubscribeToken(token, KEY)).toBe(USER);
	});

	it("mints different tokens for different users", async () => {
		const a = await signUnsubscribeToken(USER, KEY);
		const b = await signUnsubscribeToken(`${USER}x`, KEY);
		expect(a).not.toBe(b);
	});
});

describe("refusals", () => {
	it("refuses a tampered payload (one character flipped)", async () => {
		const token = await signUnsubscribeToken(USER, KEY);
		const [payload, signature] = token.split(".");
		const flipped =
			payload.slice(0, -1) +
			// Flip the last base64url character deterministically.
			(payload.endsWith("A") ? "B" : "A");
		expect(await verifyUnsubscribeToken(`${flipped}.${signature}`, KEY)).toBeNull();
	});

	it("refuses a wrong key", async () => {
		const token = await signUnsubscribeToken(USER, KEY);
		expect(await verifyUnsubscribeToken(token, KEY_2)).toBeNull();
	});

	it("refuses malformed tokens and an empty key", async () => {
		const token = await signUnsubscribeToken(USER, KEY);
		expect(await verifyUnsubscribeToken("no-dot-here", KEY)).toBeNull();
		expect(await verifyUnsubscribeToken(".signature", KEY)).toBeNull();
		expect(await verifyUnsubscribeToken(token, "")).toBeNull();
		expect(await verifyUnsubscribeToken("!!!.%%%", KEY)).toBeNull();
	});

	it("refuses signing without a key instead of minting a forgeable token", async () => {
		await expect(signUnsubscribeToken(USER, "")).rejects.toThrow(/no signing key/);
	});
});
