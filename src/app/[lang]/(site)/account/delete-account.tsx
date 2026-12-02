"use client";

import { useState } from "react";
import type { AccountStrings } from "./strings";

/**
 * The deletion UI (add-free-accounts task 3.2, design decision 5): a typed
 * confirmation (the account's email) guards the destructive POST. 409 →
 * the cancel-first message (a subscription still holds money; the portal
 * arrives with C14). 204 → the session rows are gone server-side, so
 * navigating home renders the signed-out site.
 */
export function DeleteAccountSection({
	email,
	lang,
	strings,
}: {
	email: string;
	lang: string;
	strings: AccountStrings;
}) {
	const [open, setOpen] = useState(false);
	const [confirmation, setConfirmation] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [reauth, setReauth] = useState(false);

	async function deleteAccount(): Promise<void> {
		setPending(true);
		setError(null);
		setReauth(false);
		try {
			const response = await fetch("/api/account/delete", { method: "POST" });
			if (response.status === 403) {
				const data: unknown = await response.json().catch(() => null);
				if (
					typeof data === "object" &&
					data !== null &&
					(data as { error?: unknown }).error === "reauth_required"
				) {
					// The sign-in is older than 15 minutes: nothing was deleted.
					setReauth(true);
					return;
				}
			}
			if (response.status === 409) {
				setError(strings.deleteCancelFirst);
				return;
			}
			if (!response.ok) {
				setError(strings.deleteError);
				return;
			}
			// The wipe removed the session rows: any request is anonymous now.
			window.location.assign(`/${lang}`);
		} catch {
			setError(strings.deleteError);
		} finally {
			setPending(false);
		}
	}

	if (!open) {
		return (
			<section aria-labelledby="delete-heading" className="mt-12 border-t border-neutral-200 pt-6">
				<h2 id="delete-heading" className="text-lg font-semibold">
					{strings.deleteTitle}
				</h2>
				<p className="mt-2 max-w-prose text-sm text-neutral-600">{strings.deleteBody}</p>
				<button
					type="button"
					onClick={() => setOpen(true)}
					className="mt-3 rounded border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
				>
					{strings.deleteButton}
				</button>
			</section>
		);
	}

	const confirmed = confirmation === email;

	return (
		<section aria-labelledby="delete-heading" className="mt-12 border-t border-neutral-200 pt-6">
			<h2 id="delete-heading" className="text-lg font-semibold">
				{strings.deleteTitle}
			</h2>
			<p className="mt-2 max-w-prose text-sm text-neutral-600">{strings.deleteBody}</p>
			<label htmlFor="delete-confirmation" className="mt-3 block text-sm font-medium">
				{strings.deleteConfirmLabel}
			</label>
			<input
				id="delete-confirmation"
				type="email"
				autoComplete="email"
				value={confirmation}
				onChange={(event) => setConfirmation(event.currentTarget.value)}
				disabled={pending}
				className="mt-1 w-full max-w-sm rounded border border-neutral-500 bg-transparent px-2 py-1.5"
			/>
			<div className="mt-3 flex gap-2">
				<button
					type="button"
					onClick={deleteAccount}
					disabled={!confirmed || pending}
					className="rounded bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-600 disabled:opacity-50"
				>
					{pending ? strings.deleting : strings.deleteButton}
				</button>
				<button
					type="button"
					onClick={() => {
						setOpen(false);
						setConfirmation("");
						setError(null);
						setReauth(false);
					}}
					disabled={pending}
					aria-label="×"
					className="rounded border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
				>
					×
				</button>
			</div>
			{reauth && (
				<div role="alert" className="mt-3 text-sm">
					<p className="text-red-700">{strings.deleteReauthRequired}</p>
					{/* The sign-in page honors ?return= only for a path inside this
					    language tree, so the fresh link lands back on the account page. */}
					<a
						href={`/${lang}/signin?return=${encodeURIComponent(`/${lang}/account`)}`}
						className="mt-2 inline-block rounded border border-neutral-900 bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-700"
					>
						{strings.deleteReauthButton}
					</a>
				</div>
			)}
			{error && (
				<p role="alert" className="mt-3 text-sm text-red-700">
					{error}
				</p>
			)}
		</section>
	);
}
