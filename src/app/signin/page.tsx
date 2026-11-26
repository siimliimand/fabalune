import type { Metadata } from "next";
import { SignInForm } from "./sign-in-form";

/**
 * Minimal sign-in page (task 7.5). A static top-level segment outside [lang],
 * like /dev — dev/staging plumbing, not a translated content route.
 */
export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
	return (
		<main>
			<h1>Sign in</h1>
			<p>Use a one-time sign-in link or Google. Only allowlisted addresses can sign in.</p>
			<SignInForm />
		</main>
	);
}
