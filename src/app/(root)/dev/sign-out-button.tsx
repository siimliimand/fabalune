"use client";

import { useState } from "react";

/**
 * Sign-out button for the /dev page (task 7.5). POSTs an empty JSON body to
 * the better-auth sign-out endpoint (POST /api/auth/sign-out), which clears
 * the session cookie, then reloads so the server component re-renders in its
 * signed-out state.
 */
export function SignOutButton() {
	const [pending, setPending] = useState(false);

	async function signOut(): Promise<void> {
		setPending(true);
		try {
			await fetch("/api/auth/sign-out", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({}),
			});
		} finally {
			// Reload even if the request failed: the cookie may be gone anyway,
			// and a stuck button is worse than a stale page.
			window.location.reload();
		}
	}

	return (
		<button type="button" onClick={signOut} disabled={pending}>
			{pending ? "Signing out…" : "Sign out"}
		</button>
	);
}
