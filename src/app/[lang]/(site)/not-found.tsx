import { NotFoundBody } from "@/components/layout/NotFoundBody";

/**
 * "Page not found" inside a valid language: every `notFound()` raised below
 * the site layout (unknown story or section, a book's missing episode)
 * renders here, inside the language's header and footer. The framework
 * answers 404 and adds `noindex`.
 */
export default function SiteNotFound() {
	return <NotFoundBody />;
}
