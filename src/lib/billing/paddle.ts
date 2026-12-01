import { ZodError, z } from "zod";
import { registerBillingProvider, registerBillingProviderFactory } from "./registry";
import type { BillingEvent, BillingProvider, BillingSubscriptionStatus } from "./types";

/**
 * Paddle Billing adapter for the provider-neutral billing contract (design
 * decision 10). Web Crypto only (no node:crypto, no Paddle SDK — bundle
 * budget), so it runs on the Workers runtime and stays unit-testable in plain
 * Node.
 *
 * ## Signature verification
 *
 * Per Paddle's docs (developer.paddle.com/webhooks/signature-verification):
 *
 * - Every delivery carries `Paddle-Signature: ts=<unix seconds>;h1=<hex hmac>`.
 *   During secret rotation Paddle sends more than one `h1`; any match passes.
 * - The signed input is the exact raw body prefixed with the signed timestamp:
 *   `ts + ":" + rawBody` (the timestamp is part of the signed material — that
 *   is what makes the replay check below unforgeable).
 * - The signature is HMAC-SHA256 over that input, keyed with the notification
 *   destination's secret (`pdl_ntfset_…`), hex-encoded.
 * - The SDKs enforce a **five-second** timestamp tolerance by default; we do
 *   the same ({@link DEFAULT_TOLERANCE_MS}), configurable per provider, and
 *   reject timestamps symmetrically into the past *and* the future, like
 *   Paddle's own Go SDK.
 * - Header parsing is lenient (whitespace, unknown future keys, duplicate
 *   `h1`s) but a delivery without a valid `ts` and at least one `h1` is
 *   rejected; comparison of the hex digests never exits early.
 * - Without a configured secret the verification fails closed, but the HMAC is
 *   still computed and compared so the call's timing does not reveal
 *   configuration.
 *
 * ## Event parsing
 *
 * Envelope and entity shapes follow Paddle's webhook schema (every payload:
 * `event_id`, `event_type`, `occurred_at` (RFC 3339), `notification_id`,
 * `data`). Mapping into {@link BillingEvent}:
 *
 * | Paddle                                   | BillingEvent                     |
 * | ---------------------------------------- | -------------------------------- |
 * | `event_id`                               | `eventId`                        |
 * | `event_type`                             | `type`                           |
 * | `occurred_at`                            | `occurredAt` (ms)                |
 * | `data.id`                                | `subscription.providerSubId`     |
 * | `data.custom_data?.userId`               | `subscription.userId` (or null)  |
 * | `data.status`                            | `subscription.status` (1:1)      |
 * | `data.items[0].price.id`                 | `subscription.plan` (or null)    |
 * | `data.current_billing_period?.ends_at`   | `subscription.currentPeriodEnd`  |
 * | `data.scheduled_change` `action=cancel`  | `subscription.cancelAt`          |
 *
 * Choices worth recording:
 *
 * - **`plan` = the first item's price id.** Paddle Billing has no separate
 *   plan concept; a subscription holds `items`, each with a `price`. We sell
 *   single-price subscriptions, so the first item's `price.id` identifies the
 *   plan.
 * - **Statuses map 1:1** (`active`, `trialing`, `past_due`, `paused`,
 *   `canceled` — Paddle Billing's documented set, the same union as
 *   `BillingSubscriptionStatus`). Unknown statuses are rejected, not guessed.
 * - **Events without a subscription** (`customer.updated`, `transaction.*`, …
 *   — anything not prefixed `subscription.`) parse to a `BillingEvent` without
 *   the `subscription` field: accept the known envelope, map what is mappable.
 *   Processing such events is a no-op for subscriptions but their ids still
 *   land in `webhook_events` for de-duplication.
 * - **Strictness.** Paddle-owned objects (`data` and friends) are parsed with
 *   `z.looseObject`: Paddle evolves its payloads additively and a webhook must
 *   not break because a future field appears. `custom_data` is *our* payload
 *   (set by our checkout); it must carry `userId` but tolerates extra keys —
 *   a strict parse would drop a paid subscription over a harmless key.
 *   Anything genuinely malformed throws `z.ZodError`.
 */

/** Matches Paddle's SDK default (five seconds). */
export const DEFAULT_TOLERANCE_MS = 5_000;

const SIGNATURE_HEADER = "Paddle-Signature";

export type VerifyWebhookOptions = {
	/** The notification destination's secret (`pdl_ntfset_…`). `undefined` fails closed. */
	secret: string | undefined;
	/** "Now" in ms; defaults to `Date.now()`. Injectable for tests. */
	now?: number;
	/** Replay tolerance in ms; defaults to {@link DEFAULT_TOLERANCE_MS}. */
	toleranceMs?: number;
};

/**
 * Lenient parse of a `Paddle-Signature` header value into its `ts` string (kept
 * verbatim — it is signed material) and every `h1` signature (secret rotation).
 * Returns `null` when the header cannot be trusted for verification.
 */
export function parseSignatureHeader(header: string): {
	timestamp: string;
	signatures: string[];
} | null {
	let timestamp: string | undefined;
	const signatures: string[] = [];
	for (const part of header.split(";")) {
		const equals = part.indexOf("=");
		if (equals === -1) {
			continue;
		}
		const key = part.slice(0, equals).trim();
		const value = part.slice(equals + 1).trim();
		if (key === "ts" && timestamp === undefined && /^\d+$/.test(value)) {
			timestamp = value;
		} else if (key === "h1" && /^[0-9a-f]+$/.test(value)) {
			signatures.push(value);
		}
	}
	if (timestamp === undefined || signatures.length === 0) {
		return null;
	}
	return { timestamp, signatures };
}

/**
 * Constant-time comparison of two hex strings. The loop walks the longer
 * string, XOR-folds every character pair into a running difference and never
 * exits early; the length difference is folded in first, so out-of-range reads
 * (which XOR as 0) can never produce a false match. Cost is data-independent.
 */
function constantTimeHexEqual(provided: string, expected: string): boolean {
	let difference = provided.length ^ expected.length;
	const longest = Math.max(provided.length, expected.length);
	for (let i = 0; i < longest; i++) {
		const a = i < provided.length ? provided.charCodeAt(i) : 0;
		const b = i < expected.length ? expected.charCodeAt(i) : 0;
		difference |= a ^ b;
	}
	return difference === 0;
}

/**
 * Placeholder key for the unconfigured case: Web Crypto rejects zero-length
 * HMAC keys (`importKey` raw), and {@link verifyWebhookWith} must still do the
 * same work whether or not a secret is configured. The `configured` flag, not
 * this value, decides the outcome.
 */
const UNCONFIGURED_HMAC_KEY = "fabaluna-billing-unconfigured";

/** HMAC-SHA256 over Web Crypto (`crypto.subtle`), hex-encoded. */
async function hmacSha256Hex(key: string, message: string): Promise<string> {
	const encoder = new TextEncoder();
	const cryptoKey = await crypto.subtle.importKey(
		"raw",
		encoder.encode(key),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const mac = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message));
	let hex = "";
	for (const byte of new Uint8Array(mac)) {
		hex += byte.toString(16).padStart(2, "0");
	}
	return hex;
}

/**
 * Injectable verification core (see {@link createPaddleProvider} for why the
 * secret travels through here instead of an environment read). Steps: parse
 * the header, enforce the replay tolerance, recompute the HMAC over
 * `ts:rawBody`, compare against every `h1` in constant time.
 */
export async function verifyWebhookWith(
	rawBody: string,
	headers: Headers,
	opts: VerifyWebhookOptions,
): Promise<boolean> {
	const header = headers.get(SIGNATURE_HEADER);
	if (header === null) {
		return false;
	}
	const parsed = parseSignatureHeader(header);
	if (parsed === null) {
		return false;
	}
	const toleranceMs = opts.toleranceMs ?? DEFAULT_TOLERANCE_MS;
	const now = opts.now ?? Date.now();
	if (Math.abs(now - Number(parsed.timestamp) * 1000) > toleranceMs) {
		return false;
	}
	// The empty-key HMAC still runs when no secret is configured so the timing
	// does not reveal configuration; `configured` fails closed below.
	const expected = await hmacSha256Hex(
		opts.secret ?? UNCONFIGURED_HMAC_KEY,
		`${parsed.timestamp}:${rawBody}`,
	);
	const configured = opts.secret !== undefined && opts.secret.length > 0;
	let matched = false;
	for (const provided of parsed.signatures) {
		if (constantTimeHexEqual(provided, expected)) {
			matched = true;
		}
	}
	return matched && configured;
}

/** Paddle Billing's documented subscription statuses — our union, verbatim. */
const paddleSubscriptionStatuses = [
	"active",
	"trialing",
	"past_due",
	"paused",
	"canceled",
] as const satisfies readonly BillingSubscriptionStatus[];

const subscriptionStatusSchema = z.enum(paddleSubscriptionStatuses);

/**
 * Our own checkout payload. Loose (unknown keys pass through): a stray key —
 * added by a future checkout version or by Paddle tooling — must not throw,
 * because a schema rejection is acknowledged 200 "rejected" and the paid
 * subscription would be dropped for good (harden-review-findings 1.2).
 * `userId` stays required whenever `custom_data` is present.
 */
const customDataSchema = z.looseObject({
	userId: z.string().min(1),
});

/**
 * The parts of Paddle's subscription entity we consume. Loose about
 * everything we do not need: Paddle adds fields over time and a webhook must
 * survive additive change. Field presence mirrors their schema (`status`,
 * `items` required; `custom_data`, `current_billing_period`, `scheduled_change`
 * nullable).
 */
const subscriptionDataSchema = z.looseObject({
	id: z.string().min(1),
	status: subscriptionStatusSchema,
	items: z
		.array(z.looseObject({ price: z.looseObject({ id: z.string().min(1) }).nullish() }))
		.min(1),
	custom_data: customDataSchema.nullish(),
	current_billing_period: z.looseObject({ ends_at: z.iso.datetime({ offset: true }) }).nullish(),
	scheduled_change: z
		.looseObject({
			action: z.enum(["cancel", "pause", "resume"]),
			effective_at: z.iso.datetime({ offset: true }),
		})
		.nullish(),
});

/** Every Paddle webhook shares this envelope (`data` is the entity snapshot). */
const eventEnvelopeSchema = z
	.looseObject({
		event_id: z.string().min(1),
		event_type: z.string().min(1),
		occurred_at: z.iso.datetime({ offset: true }),
		data: z.unknown(),
	})
	.check((payload) => {
		// Format-valid but unparseable datetimes exist (e.g. 2024-02-30).
		if (Number.isNaN(Date.parse(payload.value.occurred_at))) {
			payload.issues.push({
				code: "custom",
				input: payload.value,
				message: "occurred_at is not a parseable datetime",
			});
		}
	});

/** RFC 3339 string → Unix ms; `ZodError` on a string `Date.parse` cannot read. */
function toMs(iso: string): number {
	const ms = Date.parse(iso);
	if (Number.isNaN(ms)) {
		throw new ZodError([
			{ code: "custom", path: [], input: iso, message: "not a parseable datetime" },
		]);
	}
	return ms;
}

/**
 * Parse a verified webhook body into the neutral {@link BillingEvent} shape.
 * Subscription events (event types prefixed `subscription.`) carry the full
 * subscription snapshot in `data`; every other event type parses without a
 * `subscription` field. Throws `z.ZodError` on anything malformed.
 */
export function parseEvent(rawBody: string): BillingEvent {
	let body: unknown;
	try {
		body = JSON.parse(rawBody);
	} catch {
		throw new ZodError([
			{ code: "custom", path: [], input: rawBody, message: "webhook body is not valid JSON" },
		]);
	}
	const envelope = eventEnvelopeSchema.parse(body);
	const base = {
		eventId: envelope.event_id,
		type: envelope.event_type,
		occurredAt: toMs(envelope.occurred_at),
	};
	if (!envelope.event_type.startsWith("subscription.")) {
		return base;
	}
	const data = subscriptionDataSchema.parse(envelope.data);
	const scheduled = data.scheduled_change;
	return {
		...base,
		subscription: {
			providerSubId: data.id,
			userId: data.custom_data?.userId ?? null,
			status: data.status,
			plan: data.items[0]?.price?.id ?? null,
			currentPeriodEnd:
				data.current_billing_period?.ends_at !== undefined &&
				data.current_billing_period.ends_at !== null
					? toMs(data.current_billing_period.ends_at)
					: null,
			cancelAt: scheduled?.action === "cancel" ? toMs(scheduled.effective_at) : null,
		},
	};
}

/**
 * Builds the Paddle provider bound to a request's configuration. This is what
 * the webhook route calls per request — Workers secrets arrive with the
 * request, not the module — via `createBillingProvider("paddle", { secret:
 * env.PADDLE_WEBHOOK_SECRET })` or directly:
 *
 * ```ts
 * const provider = createPaddleProvider({ secret: env.PADDLE_WEBHOOK_SECRET });
 * ```
 */
export function createPaddleProvider(opts: {
	secret: string | undefined;
	toleranceMs?: number;
}): BillingProvider {
	return {
		id: "paddle",
		verifyWebhook: (rawBody, headers) => verifyWebhookWith(rawBody, headers, opts),
		parseEvent,
	};
}

/**
 * Module-load registration: a secret-less instance (verification fails closed;
 * parsing still works) plus the factory {@link createBillingProvider} dispatches
 * to. Loaded automatically by importing this module.
 */
export const paddleProvider: BillingProvider = createPaddleProvider({ secret: undefined });

registerBillingProvider(paddleProvider);
// The factory seam carries only the secret (see registry.ts); a custom
// tolerance is available on createPaddleProvider directly.
registerBillingProviderFactory("paddle", (opts) => createPaddleProvider({ secret: opts?.secret }));
