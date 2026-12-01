/**
 * The digest's SENDING half (add-weekly-email task 2.4, design decision 4):
 * the magic-link sender's discipline (src/lib/auth/magic-link.ts) — plain
 * `fetch` against the Resend HTTP API, injectable so tests fake it, dev
 * logs instead of sends, missing configuration fails LOUDLY — plus
 * `runWeeklyEmail`, the orchestrator the Friday cron and `pnpm email
 * weekly` both call.
 *
 * The orchestrator takes PORTS (listOptedIn / listNewStories / stamp /
 * send), so the Workers runtime wires them to the drizzle-over-binding
 * queries (worker.ts) and the laptop script wires them to the pipeline
 * REST client (scripts/email.ts) — one orchestration, two executors (the
 * metrics-script pattern; nothing under `src/` may import `pipeline/`, so
 * the port seam instead of a direct REST dependency).
 *
 * Failures are logged, never thrown: the cron path treats a throw as a
 * failed invocation and nothing more, so a bad Friday must not surface as
 * an outage. A user whose send fails is skipped WITHOUT a stamp, so the
 * next run's window covers their gap.
 */

import type { OptedInRecipient } from "../../db/queries/email";
import { digestWindowStart } from "../../db/queries/email";
import { signUnsubscribeToken, type UnsubscribeKeyEnv, unsubscribeKey } from "./unsubscribe-token";
import { buildWeeklyDigest, type OutboundEmail } from "./weekly";

/**
 * Bindings set per deployment (wrangler secret) and therefore missing from
 * the generated CloudflareEnv interface. Local dev/preview deliberately
 * sets none of them: the sender logs instead of sending.
 */
export type SenderEnv = {
	RESEND_API_KEY?: string;
	EMAIL_FROM?: string;
	NEXTJS_ENV?: string;
};

type Logger = Pick<Console, "error" | "info">;

/** The send API's seams: the fetch implementation and the logger. */
export type SenderDeps = {
	fetchFn?: typeof fetch;
	log?: Logger;
};

/**
 * Build the digest sender over the environment. Development and preview log
 * the message instead of sending (NEXTJS_ENV=development reaches both
 * `next dev` and the opennextjs-cloudflare preview through .dev.vars).
 * Missing configuration outside development THROWS — call the sender only
 * after `runWeeklyEmail`'s pre-flight, or accept the loud failure.
 */
export function createDigestSender(
	env: SenderEnv,
	deps: SenderDeps = {},
): (message: OutboundEmail) => Promise<void> {
	const { RESEND_API_KEY, EMAIL_FROM } = env;
	const doFetch = deps.fetchFn ?? fetch;
	const log = deps.log ?? console;

	return async (message) => {
		if (env.NEXTJS_ENV === "development") {
			log.info(
				// No recipient address in logs (privacy): subject and size only.
				`[weekly-email] dev mode, digest not sent: "${message.subject}" (${message.html.length} bytes html)`,
			);
			return;
		}

		if (!RESEND_API_KEY) {
			throw new Error(
				"[weekly-email] RESEND_API_KEY is not set; cannot send the digest outside development. Set it with `wrangler secret put RESEND_API_KEY` (already present where magic links work).",
			);
		}
		if (!EMAIL_FROM) {
			throw new Error(
				'[weekly-email] EMAIL_FROM is not set; cannot send the digest. Set it with `wrangler secret put EMAIL_FROM`, e.g. "Fabaluna <stories@fabaluna.com>".',
			);
		}

		const response = await doFetch("https://api.resend.com/emails", {
			method: "POST",
			headers: {
				Authorization: `Bearer ${RESEND_API_KEY}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				from: EMAIL_FROM,
				to: message.to,
				subject: message.subject,
				html: message.html,
				text: message.text,
				headers: message.headers,
			}),
		});

		if (!response.ok) {
			const detail = (await response.text().catch(() => "")).slice(0, 200);
			throw new Error(
				`[weekly-email] Resend rejected a digest (HTTP ${response.status}): ${detail}`,
			);
		}
	};
}

/** One language's slice of a run. */
export type WeeklyRunSlice = {
	lang: string;
	/** Opted-in users considered. */
	recipients: number;
	/** Emails actually sent (and stamped). */
	sent: number;
	/** Users with nothing new since their window start. */
	skippedEmpty: number;
	/** Users whose send failed (no stamp — the next run covers them). */
	failed: number;
};

/**
 * The orchestrator's ports. The query ports mirror src/db/queries/email.ts;
 * the Workers wiring passes drizzle-over-binding implementations, the
 * laptop script passes REST ones.
 */
export type WeeklyEmailPorts = {
	now: () => number;
	/** The site origin for story + unsubscribe links (SITE_URL's value). */
	origin: string;
	/** The enabled languages, one digest sweep each. */
	languages: readonly string[];
	/**
	 * The opted-in recipients of ONE language's digest. There is no per-user
	 * digest language yet, so today's wirings return every opted-in user for
	 * every language; the port takes the language so a future per-user
	 * choice changes only the query, not the orchestrator.
	 */
	listOptedIn: (lang: string) => Promise<OptedInRecipient[]>;
	listNewStories: (
		lang: string,
		since: number,
		until: number,
	) => Promise<Array<{ slug: string; title: string }>>;
	stamp: (userId: string, at: number) => Promise<void>;
	send: (message: OutboundEmail) => Promise<void>;
	log?: Logger;
};

/**
 * The weekly run: per language, list that language's opted-in users,
 * select what is new since each user's window (last email, else opt-in
 * moment), skip the empty, send sequentially (Resend rate limits; MVP
 * volumes make the batch endpoint unnecessary), stamp ONLY on a successful
 * send — and never more than one digest per user per run.
 *
 * Configuration is pre-flighted BEFORE any send: a missing key, secret or
 * origin outside development aborts the whole run with one loud logged
 * error — a half-sent digest over silent misconfiguration is the worse
 * failure (design decision 4).
 */
export async function runWeeklyEmail(
	env: SenderEnv & UnsubscribeKeyEnv,
	ports: WeeklyEmailPorts,
): Promise<WeeklyRunSlice[]> {
	const log = ports.log ?? console;
	const now = ports.now();

	const signingKey = unsubscribeKey(env);
	const missing: string[] = [];
	if (env.NEXTJS_ENV !== "development") {
		if (!env.RESEND_API_KEY) {
			missing.push("RESEND_API_KEY");
		}
		if (!env.EMAIL_FROM) {
			missing.push("EMAIL_FROM");
		}
	}
	if (!signingKey) {
		missing.push("BETTER_AUTH_SECRET (or EMAIL_UNSUBSCRIBE_SECRET)");
	}
	if (!ports.origin) {
		missing.push("SITE_URL");
	}
	if (missing.length > 0) {
		log.error(
			`[weekly-email] run aborted before any send — missing configuration: ${missing.join(", ")}. Provision the secrets and retry; nothing was sent and no stamps moved.`,
		);
		return [];
	}

	const slices: WeeklyRunSlice[] = [];
	// At most ONE digest per user per run (accounts spec, "Weekly new-stories
	// email"). There is no per-user digest language yet, so languages are
	// swept in ENABLED_LANGUAGES order and the first language with news for a
	// user wins; `sentTo` skips that user in every later language even if the
	// stamp write failed. A failed send neither stamps nor blocks a later
	// language (the window stays, so the next run covers the gap).
	const sentTo = new Set<string>();
	for (const lang of ports.languages) {
		const recipients = await ports.listOptedIn(lang);
		const slice: WeeklyRunSlice = {
			lang,
			recipients: recipients.length,
			sent: 0,
			skippedEmpty: 0,
			failed: 0,
		};
		slices.push(slice);

		for (const recipient of recipients) {
			if (sentTo.has(recipient.userId)) {
				slice.skippedEmpty++;
				continue;
			}
			try {
				const stories = await ports.listNewStories(lang, digestWindowStart(recipient), now);
				if (stories.length === 0) {
					slice.skippedEmpty++;
					continue;
				}
				const token = await signUnsubscribeToken(recipient.userId, signingKey);
				const message = buildWeeklyDigest({
					email: recipient.email,
					lang,
					stories,
					origin: ports.origin,
					unsubscribeToken: token,
				});
				await ports.send(message);
				sentTo.add(recipient.userId);
				slice.sent++;
			} catch (error) {
				slice.failed++;
				// The user id, never the address (privacy).
				log.error(
					`[weekly-email] ${lang} digest for user ${recipient.userId} failed (no stamp; next run covers them): ${
						error instanceof Error ? error.message : error
					}`,
				);
				continue;
			}
			// Only a successful send moves the window (design decision 4). A
			// stamp failure is logged, not counted as a failed send: the mail
			// went out, and sentTo still holds this run to one digest.
			try {
				await ports.stamp(recipient.userId, now);
			} catch (error) {
				log.error(
					`[weekly-email] stamp for user ${recipient.userId} failed (the next run may repeat news): ${
						error instanceof Error ? error.message : error
					}`,
				);
			}
		}
	}

	log.info(
		`[weekly-email] run complete: ${slices
			.map(
				(s) =>
					`${s.lang} ${s.sent}/${s.recipients} sent, ${s.skippedEmpty} empty, ${s.failed} failed`,
			)
			.join("; ")}`,
	);
	return slices;
}
