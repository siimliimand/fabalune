"use client";

import { useState } from "react";

/**
 * Sign-out for the account area (add-free-accounts task 3.2) — the dev
 * page's button pattern: POST /api/auth/sign-out, then reload so the server
 * component re-renders signed-out.
 */
export function SignOutButton({ label }: { label: string }) {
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
			window.location.reload();
		}
	}

	return (
		<button
			type="button"
			onClick={signOut}
			disabled={pending}
			className="rounded border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
		>
			{label}
		</button>
	);
}
