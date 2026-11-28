"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * The favorites heart (add-free-accounts task 3.3, design decision 3) — a
 * client component on story and book pages. Public pages are ISR-cached and
 * SHARED across visitors, so per-user state resolves entirely client-side:
 * a mount-time GET /api/favorites sets the initial state (401 → anonymous:
 * a sign-in link carrying the current path as the post-sign-in return),
 * the toggle is optimistic (POST /api/favorites, revert on failure), and
 * the page's cached HTML never holds user state.
 */

export type FavoriteToggleStrings = {
	add: string;
	remove: string;
	signIn: string;
};

type State =
	| { kind: "loading" }
	| { kind: "anonymous" }
	| { kind: "error" }
	| { kind: "ready"; favorited: boolean };

export function FavoriteToggle({
	storyId,
	lang,
	returnPath,
	strings,
}: {
	storyId: string;
	lang: string;
	/** The current page's path, carried through sign-in as the return. */
	returnPath: string;
	strings: FavoriteToggleStrings;
}) {
	const [state, setState] = useState<State>({ kind: "loading" });

	useEffect(() => {
		let cancelled = false;
		async function load(): Promise<void> {
			try {
				const response = await fetch("/api/favorites", { headers: { accept: "application/json" } });
				if (cancelled) {
					return;
				}
				if (response.status === 401) {
					setState({ kind: "anonymous" });
					return;
				}
				if (!response.ok) {
					setState({ kind: "error" });
					return;
				}
				const body = (await response.json()) as { storyIds?: unknown };
				const favorited = Array.isArray(body.storyIds) && body.storyIds.includes(storyId);
				setState({ kind: "ready", favorited });
			} catch {
				if (!cancelled) {
					setState({ kind: "error" });
				}
			}
		}
		void load();
		return () => {
			cancelled = true;
		};
	}, [storyId]);

	async function toggle(): Promise<void> {
		if (state.kind !== "ready") {
			return;
		}
		const next = !state.favorited;
		setState({ kind: "ready", favorited: next }); // optimistic
		try {
			const response = await fetch("/api/favorites", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ storyId, favorite: next }),
			});
			if (!response.ok) {
				setState({ kind: "ready", favorited: !next }); // revert
			}
		} catch {
			setState({ kind: "ready", favorited: !next }); // revert, never throw
		}
	}

	if (state.kind === "anonymous") {
		const signInHref = `/${lang}/signin?return=${encodeURIComponent(returnPath)}`;
		return (
			<Link
				href={signInHref}
				aria-label={strings.signIn}
				className="inline-flex h-11 w-11 items-center justify-center text-neutral-400 hover:text-neutral-600"
			>
				<HeartShape filled={false} />
			</Link>
		);
	}

	return (
		<button
			type="button"
			onClick={toggle}
			aria-label={state.kind === "ready" && state.favorited ? strings.remove : strings.add}
			aria-pressed={state.kind === "ready" ? state.favorited : undefined}
			disabled={state.kind !== "ready"}
			className="inline-flex h-11 w-11 items-center justify-center text-neutral-400 hover:text-neutral-600 disabled:opacity-50"
		>
			<HeartShape filled={state.kind === "ready" && state.favorited} />
		</button>
	);
}

function HeartShape({ filled }: { filled: boolean }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			className="h-5 w-5"
			fill={filled ? "currentColor" : "none"}
			stroke="currentColor"
			strokeWidth="2"
			style={filled ? { color: "#dc2626" } : undefined}
		>
			<path d="M12 21s-7.5-4.6-10-9.2C.4 8.5 2.3 4.5 6.2 4.5c2.3 0 4.1 1.3 5.8 3.4 1.7-2.1 3.5-3.4 5.8-3.4 3.9 0 5.8 4 4.2 7.3C19.5 16.4 12 21 12 21z" />
		</svg>
	);
}
