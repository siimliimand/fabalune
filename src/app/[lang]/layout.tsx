import { notFound } from "next/navigation";
import { isLang } from "@/lib/languages";

/**
 * Language segment layout (design decision 8).
 *
 * There is no middleware/proxy (Next.js 16 "proxy.ts" support in OpenNext is
 * experimental and on-demand ISR requests bypass it), so language validation
 * lives here: any URL whose first segment is not an enabled language renders
 * the 404 page. The root layout owns `<html lang>`; this layout must not
 * restructure it.
 */
export default async function LangLayout({
	children,
	params,
}: {
	children: React.ReactNode;
	params: Promise<{ lang: string }>;
}) {
	const { lang } = await params;
	if (!isLang(lang)) {
		notFound();
	}
	return children;
}
