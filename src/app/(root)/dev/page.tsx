import { getCloudflareContext } from "@opennextjs/cloudflare";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { devSurfaceEnabled } from "@/lib/auth/dev-surface";
import { getAuth } from "@/lib/auth/server";
import { SignOutButton } from "./sign-out-button";

/**
 * Private dev page (task 7.5): shows the current better-auth session and a
 * sign-out button.
 *
 * force-dynamic: the page is inherently per-request (it reads the session
 * cookie via auth.api.getSession -> headers()), and getAuth(
 * getCloudflareContext().env) needs a live request context. Opting out of
 * prerendering keeps both out of any build-time static evaluation — Next
 * would otherwise attempt a prerender pass here before bailing on the
 * dynamic headers() call.
 */
export const dynamic = "force-dynamic";

export default async function DevPage() {
	// Same per-request auth construction as the API route (design decision 9):
	// sync request context is valid during dynamic rendering.
	const { env } = getCloudflareContext();
	// Not reachable in production (harden-review-findings 2.6).
	if (!devSurfaceEnabled(env)) {
		notFound();
	}
	const auth = getAuth(env);
	const session = await auth.api.getSession({ headers: await headers() });

	if (!session) {
		// "Private" here means: nothing of substance without a session. The
		// page stays viewable rather than redirecting — this is a dev-only
		// debugging surface, and every protected resource (e.g. paid audio)
		// must enforce its entitlement at its own endpoint regardless; there
		// is no middleware and no route guard (design decision 8), so a page
		// level check alone would never be the security boundary.
		return (
			<main>
				<h1>Dev</h1>
				<p>You are signed out.</p>
				{/* The spike /signin page was removed in add-free-accounts (design
				    decision 1); sign-in lives in the language tree now. */}
				<Link href="/en/signin">Go to sign-in</Link>
			</main>
		);
	}

	const { user } = session;
	return (
		<main>
			<h1>Dev</h1>
			<p>Signed in.</p>
			<dl>
				<dt>User ID</dt>
				<dd>{user.id}</dd>
				<dt>Name</dt>
				<dd>{user.name}</dd>
				<dt>Email</dt>
				<dd>{user.email}</dd>
			</dl>
			<SignOutButton />
			<p>
				{/* Exercises the audio entitlement paths (paid vs. free streams) of task 9.5. */}
				<Link href="/dev/stream-test">Stream test</Link>
			</p>
		</main>
	);
}
