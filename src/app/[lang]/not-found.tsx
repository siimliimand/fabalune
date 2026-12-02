import { NotFoundBody } from "@/components/layout/NotFoundBody";

/**
 * The 404 for an address whose language segment is not an enabled language
 * (`/xx/…`, `/nothing-here`): the site layout rejected it, so no header or
 * footer exist; the page is the same localized text in the default language,
 * inside the language root document (stylesheet and bedtime bootstrap
 * included). Unmatched routes are handled by `src/app/global-not-found.tsx`.
 */
export default function LangNotFound() {
	return (
		<main className="bedtime-scope mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-4">
			<NotFoundBody />
		</main>
	);
}
