"use client";

import { type FormEvent, useRef, useState } from "react";

/**
 * The localized sign-in form (add-free-accounts task 3.1) — the spike's
 * sign-in-form.tsx behaviour, localized and Turnstile-gated. Talks to the
 * better-auth catch-all handler with plain, always same-origin fetches, so
 * the browser sends the Origin header better-auth's CSRF check requires.
 *
 *   POST /api/auth/sign-in/magic-link  body { email, callbackURL, turnstileToken }
 *   POST /api/auth/sign-in/social      body { provider, callbackURL, turnstileToken }
 *
 * The wrapper (src/lib/auth/route-guard.ts) verifies the token server-side
 * and strips it before better-auth sees the body. The widget renders
 * implicitly from the .cf-turnstile div: the api.js script (allowed by the
 * sign-in route's CSP rule) scans for it after hydration and injects a
 * hidden input whose name `data-response-field-name` sets — reading the
 * form's FormData therefore picks the token up without touching the
 * widget's JS API. Cloudflare's dummy site key auto-passes, so dev/e2e/
 * staging need no interaction. When no site key is configured the widget is
 * simply not rendered — the server gate (fail-closed outside development)
 * still decides what a send does.
 *
 * The magic-link endpoint answers { status: true } whether or not the
 * address is allowlisted (the sender refuses silently), so the UI must not
 * claim anything about the specific address: every 200 produces the same
 * neutral "check your inbox" state — the spike's response identity,
 * preserved (design decision 1). A non-2xx answer (400 failed challenge,
 * 429 rate limit, 5xx) is not about the address — nothing was sent — so it
 * shows the generic retry error (harden-review-findings 2.6). Turnstile
 * tokens are single-use: the widget is reset after every attempt so a retry
 * carries a fresh one.
 */

export type SignInStrings = {
	emailLabel: string;
	sendLink: string;
	sending: string;
	sent: string;
	sendError: string;
	challengeRequired: string;
	googleButton: string;
	googleRedirecting: string;
	googleError: string;
	widgetLabel: string;
};

type MagicLinkState = "idle" | "sending" | "sent" | "error" | "challenge";

const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";

/**
 * Runs while the page is parsed — right after the widget's div, before api.js
 * (async) scans for it — and gives the widget its dark appearance when bedtime
 * mode is applied (player spec "Bedtime mode": no light box in a dark room).
 * A fixed string: no user input reaches it. Changing bedtime later on this
 * page takes effect at the next load.
 */
const TURNSTILE_THEME_SCRIPT = `(function(){var d=document.querySelector(".cf-turnstile");if(d&&document.documentElement.getAttribute("data-bedtime")==="on")d.setAttribute("data-theme","dark")})()`;

/** The slice of the widget's global API this form uses (api.js sets window.turnstile). */
type TurnstileApi = { reset: (widget?: string | HTMLElement) => void };

/** Reset the implicitly rendered widget so the next attempt gets a fresh token. */
function resetTurnstile(): void {
	try {
		(window as Window & { turnstile?: TurnstileApi }).turnstile?.reset();
	} catch {
		// No widget (no site key, script blocked): nothing to reset.
	}
}

/** Pull a human-readable message out of a better-auth error body, if any. */
function messageFrom(data: unknown): string | null {
	if (typeof data === "object" && data !== null && "message" in data) {
		const message = (data as { message: unknown }).message;
		if (typeof message === "string" && message.length > 0) {
			return message;
		}
	}
	return null;
}

export function SignInForm({
	lang,
	siteKey,
	strings,
}: {
	lang: string;
	siteKey: string | null;
	strings: SignInStrings;
}) {
	const [magicLinkState, setMagicLinkState] = useState<MagicLinkState>("idle");
	const [googlePending, setGooglePending] = useState(false);
	const [googleError, setGoogleError] = useState<string | null>(null);

	/**
	 * The post-verify landing page: the account area of THIS language,
	 * unless the visitor came from a story's heart — its link carries
	 * `?return=<path>` (design decisions 1 and 3). Resolved at submit time
	 * from the browser URL (the page itself must not read searchParams —
	 * a statically-rendered route cannot in the ISR pass). The value is
	 * honored ONLY when it is a path inside this language tree, so the
	 * sign-in link can never redirect off-site.
	 */
	function callbackUrl(): string {
		if (typeof window === "undefined") {
			return `/${lang}/account`;
		}
		const raw = new URLSearchParams(window.location.search).get("return");
		if (!raw?.startsWith(`/${lang}/`) || raw.includes("//") || raw.length > 200) {
			return `/${lang}/account`;
		}
		return raw;
	}
	const turnstileSectionRef = useRef<HTMLDivElement | null>(null);

	/** The widget's response token, via the hidden input it injects. */
	function turnstileToken(form: HTMLFormElement): string | null {
		const field = form.querySelector<HTMLInputElement>('input[name="turnstileToken"]');
		return field?.value ?? null;
	}

	async function sendMagicLink(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		setGoogleError(null);
		const form = event.currentTarget;
		const email = String(new FormData(form).get("email") ?? "");
		const token = turnstileToken(form);
		// No token yet: the widget is showing its interactive checkbox (managed
		// mode decides per visitor). Posting would only earn a 400 from the
		// gate and the misleading "could not send" error — ask for the check.
		if (siteKey !== null && !token) {
			setMagicLinkState("challenge");
			return;
		}
		setMagicLinkState("sending");
		try {
			const response = await fetch("/api/auth/sign-in/magic-link", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					email,
					callbackURL: callbackUrl(),
					...(token ? { turnstileToken: token } : {}),
				}),
			});
			// Body intentionally unread: a 200 is identical for allowed and
			// refused addresses, so every 200 shows the neutral state. Non-ok
			// means nothing was sent for ANY address — safe to say so.
			setMagicLinkState(response.ok ? "sent" : "error");
		} catch {
			setMagicLinkState("error");
		} finally {
			resetTurnstile();
		}
	}

	async function signInWithGoogle(): Promise<void> {
		setGoogleError(null);
		const form = turnstileSectionRef.current?.closest("form");
		const token = form ? turnstileToken(form) : null;
		if (siteKey !== null && !token) {
			setGoogleError(strings.challengeRequired);
			return;
		}
		setGooglePending(true);
		try {
			const response = await fetch("/api/auth/sign-in/social", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					provider: "google",
					callbackURL: callbackUrl(),
					...(token ? { turnstileToken: token } : {}),
				}),
			});
			const data: unknown = await response.json().catch(() => null);
			const url =
				typeof data === "object" && data !== null && "url" in data
					? (data as { url: unknown }).url
					: null;
			if (typeof url === "string") {
				window.location.assign(url);
				return;
			}
			// No redirect URL: the endpoint errored. In dev/preview this is the
			// expected case — Google credentials are absent, so the provider is
			// omitted and better-auth rejects "google" as unknown.
			setGoogleError(messageFrom(data) ?? strings.googleError);
		} catch {
			setGoogleError(strings.googleError);
		} finally {
			setGooglePending(false);
			resetTurnstile();
		}
	}

	return (
		<>
			{/* The Turnstile widget script: the sign-in route's CSP rule allows
			    this host for script-src and frame-src (the widget renders an
			    iframe). async+defer loads it once, after the .cf-turnstile div
			    below is in the DOM, so implicit rendering finds it. */}
			{siteKey !== null && <script src={TURNSTILE_SCRIPT_SRC} async defer />}
			<form onSubmit={sendMagicLink} className="mt-6 max-w-sm">
				<label htmlFor="email" className="block text-sm font-medium">
					{strings.emailLabel}
				</label>
				<div className="mt-1 flex gap-2">
					<input
						id="email"
						name="email"
						type="email"
						required
						autoComplete="email"
						disabled={magicLinkState === "sending"}
						className="min-h-11 min-w-0 flex-1 rounded border border-neutral-500 bg-transparent px-2 py-1.5"
					/>
					<button
						type="submit"
						disabled={magicLinkState === "sending"}
						className="min-h-11 rounded border border-neutral-900 bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
					>
						{magicLinkState === "sending" ? strings.sending : strings.sendLink}
					</button>
				</div>
				{/* The Turnstile widget (implicit rendering). The hidden input's
				    name is what the server-side gate expects. */}
				{siteKey !== null && (
					<div ref={turnstileSectionRef} className="mt-4">
						{/* The Turnstile widget (implicit rendering). The hidden input's
						    name is what the server-side gate expects. A div is what the
						    api.js script scans for; the aria-label names the group. */}
						{/* biome-ignore lint/a11y/useSemanticElements: the widget div must stay a div — the api.js implicit renderer scans .cf-turnstile elements; a fieldset would not be scanned. */}
						<div
							className="cf-turnstile"
							data-sitekey={siteKey}
							data-response-field-name="turnstileToken"
							data-theme="light"
							suppressHydrationWarning
							aria-label={strings.widgetLabel}
							role="group"
						/>
						{/* biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed string (TURNSTILE_THEME_SCRIPT) — no user input can reach it — and it must run at parse time, before the widget script renders. The sign-in CSP allows inline scripts. */}
						<script dangerouslySetInnerHTML={{ __html: TURNSTILE_THEME_SCRIPT }} />
					</div>
				)}
				{/* Neutral by design: never reveal whether the address is allowlisted. */}
				<p role="status" className="mt-3 text-sm text-neutral-600">
					{magicLinkState === "sent" && strings.sent}
					{magicLinkState === "error" && strings.sendError}
					{magicLinkState === "challenge" && strings.challengeRequired}
				</p>
			</form>
			<div className="mt-6">
				<button
					type="button"
					onClick={signInWithGoogle}
					disabled={googlePending}
					className="min-h-11 rounded border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
				>
					{googlePending ? strings.googleRedirecting : strings.googleButton}
				</button>
				{googleError && (
					<p role="alert" className="mt-2 text-sm text-red-700">
						{googleError}
					</p>
				)}
			</div>
		</>
	);
}
