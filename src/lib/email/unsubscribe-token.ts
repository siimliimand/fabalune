/**
 * The digest's unsubscribe token (add-weekly-email task 1.2, design
 * decision 2): `base64url(userId) + "." + base64url(HMAC-SHA256(payload,
 * key))` — a bearer credential whose ONLY power is turning the weekly email
 * off, so it needs no expiry (a link that expires is a compliance problem;
 * the effect is one click to undo on the account page).
 *
 * Pure and isomorphic: the Workers runtime (route handler, cron) signs and
 * verifies through WebCrypto, and the laptop-side tooling (`pnpm email
 * unsubscribe-url`) imports the same functions — one algorithm, one key
 * derivation. Unit tests pin roundtrip, tamper refusal and wrong-key
 * refusal.
 *
 * The key is `EMAIL_UNSUBSCRIBE_SECRET ?? BETTER_AUTH_SECRET`: no new
 * secret is provisioned for this (design decision 2) — a dedicated value is
 * honored when set, so it can be rotated independently later. Rotation
 * invalidates old links; the invalid-token state routes users to the
 * account page, where the same toggle lives.
 */

/** Domain separation: the HMAC message is the info string + the payload. */
const INFO = "fabaluna:unsubscribe:v1";

/** The secret-bearing bindings (unset from the generated CloudflareEnv). */
export type UnsubscribeKeyEnv = {
	EMAIL_UNSUBSCRIBE_SECRET?: string;
	BETTER_AUTH_SECRET?: string;
};

/** The signing key for the environment: the dedicated secret when set, else the auth secret. */
export function unsubscribeKey(env: UnsubscribeKeyEnv): string {
	return env.EMAIL_UNSUBSCRIBE_SECRET || env.BETTER_AUTH_SECRET || "";
}

function toBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(value: string): Uint8Array | null {
	const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
	// atob THROWS on characters outside the alphabet — a malformed token is a
	// refusal (null), never a crash.
	let binary: string;
	try {
		binary = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
	} catch {
		return null;
	}
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

const encoder = new TextEncoder();

async function hmac(payload: string, key: string): Promise<Uint8Array> {
	const cryptoKey = await crypto.subtle.importKey(
		"raw",
		encoder.encode(key),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	return new Uint8Array(
		await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(INFO + payload)),
	);
}

/**
 * Length-independent comparison — a plain `===` over the encodings would
 * leak the signature length byte by byte to a timing probe.
 */
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) {
		return false;
	}
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a[i] ^ b[i];
	}
	return diff === 0;
}

/**
 * Mint the one-step unsubscribe link path segment for a user: the token to
 * append to `/{lang}/unsubscribe?token=…`. An empty key throws — callers
 * pre-flight their configuration and a silently unsigned token would be a
 * forgeable link.
 */
export async function signUnsubscribeToken(userId: string, key: string): Promise<string> {
	if (!key) {
		throw new Error(
			"[unsubscribe-token] no signing key: set EMAIL_UNSUBSCRIBE_SECRET or BETTER_AUTH_SECRET",
		);
	}
	const payload = toBase64Url(encoder.encode(userId));
	const signature = toBase64Url(await hmac(payload, key));
	return `${payload}.${signature}`;
}

/**
 * Verify a token and return the user id, or null for ANY problem — a
 * malformed encoding, a tampered payload, a wrong key, an empty key.
 * Callers cannot distinguish the failure modes and need not.
 */
export async function verifyUnsubscribeToken(token: string, key: string): Promise<string | null> {
	if (!key) {
		return null;
	}
	const dot = token.indexOf(".");
	if (dot <= 0) {
		return null;
	}
	const payload = token.slice(0, dot);
	const signature = token.slice(dot + 1);
	const signatureBytes = fromBase64Url(signature);
	const payloadBytes = fromBase64Url(payload);
	if (!signatureBytes || !payloadBytes) {
		return null;
	}
	const expected = await hmac(payload, key);
	if (!constantTimeEqual(signatureBytes, expected)) {
		return null;
	}
	return new TextDecoder().decode(payloadBytes);
}
