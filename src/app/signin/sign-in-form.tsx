"use client";

import { type FormEvent, useState } from "react";

/**
 * The sign-in form (task 7.5). Talks to the better-auth catch-all handler in
 * src/app/api/auth/[...all]/route.ts (basePath /api/auth) with plain,
 * always same-origin fetches, so the browser sends the Origin header that
 * better-auth's CSRF check requires — no cookies are attached by hand.
 *
 * Endpoint shapes verified against better-auth 1.7.28:
 *   POST /api/auth/sign-in/magic-link  body { email, callbackURL? }
 *   POST /api/auth/sign-in/social      body { provider, callbackURL } -> { url, redirect: true }
 *
 * The magic-link endpoint answers { status: true } whether or not the address
 * is allowlisted (the sender refuses silently — see src/lib/auth/magic-link.ts),
 * so the UI must not claim anything about the specific address: any response
 * produces the same neutral "check your inbox" state.
 */

type MagicLinkState = "idle" | "sending" | "sent" | "error";

const LINK_SENT_MESSAGE =
	"If this address can sign in, a link is on its way (check the server console in local dev/preview — the link is logged there).";

/** Pull a human-readable message out of a better-auth error body, if there is one. */
function messageFrom(data: unknown): string | null {
	if (typeof data === "object" && data !== null && "message" in data) {
		const message = (data as { message: unknown }).message;
		if (typeof message === "string" && message.length > 0) {
			return message;
		}
	}
	return null;
}

export function SignInForm() {
	const [magicLinkState, setMagicLinkState] = useState<MagicLinkState>("idle");
	const [googlePending, setGooglePending] = useState(false);
	const [googleError, setGoogleError] = useState<string | null>(null);

	async function sendMagicLink(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		setMagicLinkState("sending");
		setGoogleError(null);
		const email = String(new FormData(event.currentTarget).get("email") ?? "");
		try {
			// Same-origin POST; callbackURL "/dev" makes the emailed verify link
			// land on the private dev page once the session cookie is set.
			const response = await fetch("/api/auth/sign-in/magic-link", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ email, callbackURL: "/dev" }),
			});
			// Body intentionally unread: the response is identical for allowed
			// and refused addresses, so there is nothing in it to branch on.
			void response;
			setMagicLinkState("sent");
		} catch {
			setMagicLinkState("error");
		}
	}

	async function signInWithGoogle(): Promise<void> {
		setGooglePending(true);
		setGoogleError(null);
		try {
			const response = await fetch("/api/auth/sign-in/social", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ provider: "google", callbackURL: "/dev" }),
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
			setGoogleError(messageFrom(data) ?? `Google sign-in failed (HTTP ${response.status}).`);
		} catch {
			setGoogleError("Google sign-in is not available right now.");
		} finally {
			setGooglePending(false);
		}
	}

	return (
		<>
			<form onSubmit={sendMagicLink}>
				<label htmlFor="email">Email</label>
				<input
					id="email"
					name="email"
					type="email"
					required
					autoComplete="email"
					disabled={magicLinkState === "sending"}
				/>
				<button type="submit" disabled={magicLinkState === "sending"}>
					{magicLinkState === "sending" ? "Sending…" : "Send sign-in link"}
				</button>
				{/* Neutral by design: never reveal whether the address is allowlisted. */}
				<p role="status">
					{magicLinkState === "sent" && LINK_SENT_MESSAGE}
					{magicLinkState === "error" && "Could not send the sign-in link. Try again."}
				</p>
			</form>
			<div>
				<button type="button" onClick={signInWithGoogle} disabled={googlePending}>
					{googlePending ? "Redirecting…" : "Sign in with Google"}
				</button>
				{googleError && <p role="alert">{googleError}</p>}
			</div>
		</>
	);
}
