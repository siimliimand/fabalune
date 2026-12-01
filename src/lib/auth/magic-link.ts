import { isAllowedEmail } from "./allowlist";

/**
 * Magic-link sender for the better-auth magicLink plugin (design decision 9).
 *
 * Free of Next.js imports so the gating logic stays readable and unit-testable
 * (the allowlist lives in ./allowlist). Everything here runs on the Workers
 * runtime: plain `fetch` against the Resend HTTP API — no SDK.
 *
 * The plugin calls this function from `POST /api/auth/sign-in/magic-link`,
 * awaits it, discards its return value and always answers `{ status: true }`
 * (verified in better-auth 1.7.28, dist/plugins/magic-link/index.mjs). So the
 * sender cannot alter the HTTP response, and refusal must happen by returning
 * silently: throwing would turn the response into an error and leak which
 * addresses are allowlisted.
 */

/** The shape the plugin passes to `sendMagicLink`; token/metadata are unused (the url carries the token). */
type SendMagicLinkData = {
	email: string;
	url: string;
	token: string;
	metadata?: Record<string, unknown>;
};

/**
 * Bindings that are set per deployment (wrangler secret/var) and therefore
 * missing from the generated CloudflareEnv interface, which only lists what
 * wrangler.jsonc and .dev.vars declare. Local dev/preview deliberately sets
 * none of these: the sender logs the link instead of sending email.
 */
type SenderEnvBindings = {
	RESEND_API_KEY?: string;
	EMAIL_FROM?: string;
};

export function createMagicLinkSender(
	env: CloudflareEnv,
): (data: SendMagicLinkData) => Promise<void> {
	const { RESEND_API_KEY, EMAIL_FROM } = env as CloudflareEnv & SenderEnvBindings;

	return async (data) => {
		// 1. Allowlist gate FIRST (launch-free-mvp design decision 2): enforced
		//    only while AUTH_ALLOWED_EMAILS is configured — with the secret
		//    absent (the launch posture) every address passes. Refusal is
		//    silent by design: the plugin's HTTP response is identical whether
		//    or not the link was sent, and it must stay that way — returning
		//    (not throwing) keeps it identical, so the response never reveals
		//    which addresses the (optional) list accepts.
		if (!isAllowedEmail(data.email, env.AUTH_ALLOWED_EMAILS)) {
			return;
		}

		// 2. Development and preview log the link instead of sending email, so
		//    local sign-in and the future end-to-end test work without a
		//    mailbox. Both see NEXTJS_ENV=development: `next dev` (via
		//    initOpenNextCloudflareForDev) and `opennextjs-cloudflare preview`
		//    load bindings from .dev.vars, which sets NEXTJS_ENV=development.
		if (env.NEXTJS_ENV === "development") {
			// No recipient address in logs (privacy) — the link alone suffices locally.
			console.log(`[magic-link] dev mode, sign-in link: ${data.url}`);
			return;
		}

		// 3. Real send through the Resend HTTP API (POST
		//    https://api.resend.com/emails, Bearer auth; body shape from
		//    resend.com/docs/api-reference/emails/send-email). Missing
		//    configuration fails loudly: skipping silently would leave an
		//    allowlisted user waiting for an email that never arrives.
		if (!RESEND_API_KEY) {
			throw new Error(
				"[magic-link] RESEND_API_KEY is not set; cannot send sign-in email outside development. Set it with `wrangler secret put RESEND_API_KEY`, or run locally where NEXTJS_ENV=development logs the link instead.",
			);
		}
		if (!EMAIL_FROM) {
			throw new Error(
				'[magic-link] EMAIL_FROM is not set; cannot send sign-in email. Set it with `wrangler secret put EMAIL_FROM`, e.g. "Fabaluna <sign-in@fabaluna.com>".',
			);
		}

		// The url echoes the client-supplied callbackURL as a query parameter,
		// so escape it for HTML contexts instead of interpolating it raw.
		const safeUrl = escapeHtml(data.url);
		const response = await fetch("https://api.resend.com/emails", {
			method: "POST",
			headers: {
				Authorization: `Bearer ${RESEND_API_KEY}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				from: EMAIL_FROM,
				to: data.email,
				subject: "Your sign-in link",
				html: [
					"<p>Click the button below to sign in to fabaluna.com.</p>",
					`<p><a href="${safeUrl}">Sign in</a></p>`,
					`<p>If the button does not work, paste this address into your browser:<br>${safeUrl}</p>`,
					// 5 minutes mirrors the magic-link plugin's default expiresIn (300 s).
					"<p>The link expires in 5 minutes and can be used once.</p>",
				].join("\n"),
				text: `Sign in to fabaluna.com: ${data.url}`,
			}),
		});

		if (!response.ok) {
			const detail = (await response.text().catch(() => "")).slice(0, 200);
			throw new Error(`[magic-link] Resend rejected the send (HTTP ${response.status}): ${detail}`);
		}
	};
}

function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}
