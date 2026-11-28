"use client";

import { useState } from "react";
import type { AccountStrings } from "./strings";

/**
 * The weekly-email opt-in section (add-weekly-email task 3.1, design
 * decision 1): a checkbox POSTing the requested state to
 * /api/email-preferences. The current value is server-read (the page is
 * already force-dynamic) and passed as a prop — the heart's client-resolve
 * pattern. Saved feedback confirms the write; 401 (an expired session)
 * renders the sign-in prompt path instead of a silent failure.
 */
export function EmailPreferencesSection({
	lang,
	initialOptIn,
	strings,
}: {
	lang: string;
	initialOptIn: boolean;
	strings: AccountStrings;
}) {
	const [optIn, setOptIn] = useState(initialOptIn);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [saved, setSaved] = useState(false);
	const [sessionLost, setSessionLost] = useState(false);

	async function setWeeklyOptIn(next: boolean): Promise<void> {
		const previous = optIn;
		// Optimistic like the favorites heart: a controlled checkbox whose
		// state waits for the fetch would visually snap back mid-flight.
		setOptIn(next);
		setPending(true);
		setError(null);
		setSaved(false);
		try {
			const response = await fetch("/api/email-preferences", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ weeklyOptIn: next }),
			});
			if (response.status === 401) {
				// The session expired server-side: offer the sign-in path
				// instead of a checkbox that silently does nothing.
				setSessionLost(true);
				return;
			}
			if (!response.ok) {
				setOptIn(previous);
				setError(strings.emailError);
				return;
			}
			// The requested state is the truth — the server's row is now it.
			setSaved(true);
		} catch {
			setOptIn(previous);
			setError(strings.emailError);
		} finally {
			setPending(false);
		}
	}

	if (sessionLost) {
		return (
			<section aria-labelledby="email-heading" className="mt-12 border-t border-neutral-200 pt-6">
				<h2 id="email-heading" className="text-lg font-semibold">
					{strings.emailTitle}
				</h2>
				<p className="mt-2 max-w-prose text-sm text-neutral-600">{strings.emailSessionLost}</p>
				<p className="mt-3">
					<a
						href={`/${lang}/signin`}
						className="rounded border border-neutral-900 bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700"
					>
						{strings.signInAction}
					</a>
				</p>
			</section>
		);
	}

	return (
		<section aria-labelledby="email-heading" className="mt-12 border-t border-neutral-200 pt-6">
			<h2 id="email-heading" className="text-lg font-semibold">
				{strings.emailTitle}
			</h2>
			<p className="mt-2 max-w-prose text-sm text-neutral-600">{strings.emailBody}</p>
			<label htmlFor="weekly-email-opt-in" className="mt-3 flex items-center gap-2 text-sm">
				<input
					id="weekly-email-opt-in"
					type="checkbox"
					checked={optIn}
					disabled={pending}
					onChange={(event) => setWeeklyOptIn(event.currentTarget.checked)}
					className="size-4"
				/>
				{strings.emailOptIn}
			</label>
			{saved && (
				<p role="status" className="mt-2 text-sm text-green-700">
					{strings.emailSaved}
				</p>
			)}
			{error && (
				<p role="alert" className="mt-2 text-sm text-red-700">
					{error}
				</p>
			)}
		</section>
	);
}
