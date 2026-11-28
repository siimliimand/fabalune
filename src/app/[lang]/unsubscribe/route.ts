import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getTranslations } from "next-intl/server";

import { getDbAsync } from "@/db/client";
import { unsubscribeByToken } from "@/lib/email/unsubscribe";
import { unsubscribeKey } from "@/lib/email/unsubscribe-token";
import { isLang } from "@/lib/languages";

// The one-step unsubscribe (add-weekly-email task 2.2, design decision 2):
// the digest's signed link lands here signed-out, so the handler is dynamic
// per request (the sitemap/feed precedent) and reads the query parameter —
// the C11 lesson's route-handler twin (route handlers ARE dynamic; the
// export documents the intent).
export const dynamic = "force-dynamic";

/**
 * Route HANDLER, not a page: the segment must serve GET (the link — flip +
 * confirmation) AND POST (RFC 8058 one-click from mailbox clients), and an
 * App Router segment cannot hold page.tsx and route.ts together. The HTML
 * is a standalone minimal document: a functional confirmation, noindex by
 * header (the metadata route is unavailable here) and by the crawler
 * policy's language-wildcard disallow of this path.
 */

const NOINDEX = { "x-robots-tag": "noindex, nofollow" } as const;

function document(title: string, bodyHtml: string, lang: string): string {
	return [
		"<!doctype html>",
		`<html lang="${lang}">`,
		'<meta charset="utf-8">',
		`<meta name="viewport" content="width=device-width, initial-scale=1">`,
		`<title>${title}</title>`,
		'<div style="max-width:32rem;margin:4rem auto;padding:0 1rem;font-family:system-ui,sans-serif">',
		`<h1 style="font-size:1.25rem">${title}</h1>`,
		bodyHtml,
		"</div>",
	].join("\n");
}

function htmlResponse(status: number, title: string, bodyHtml: string, lang: string): Response {
	return new Response(document(title, bodyHtml, lang), {
		status,
		headers: { "content-type": "text/html; charset=utf-8", ...NOINDEX },
	});
}

function readToken(request: Request): string {
	return new URL(request.url).searchParams.get("token") ?? "";
}

async function flip(request: Request, lang: string): Promise<Response> {
	const t = await getTranslations({ locale: lang, namespace: "unsubscribe" });
	const db = await getDbAsync();
	const { env } = await getCloudflareContext({ async: true });
	const outcome = await unsubscribeByToken(db, readToken(request), unsubscribeKey(env));

	const backToAccount = `<p style="margin-top:1rem"><a href="/${lang}/account">${t("backToAccount")}</a></p>`;
	if (!outcome.ok) {
		// Bearer-link risk is bounded (the token only turns email OFF), but a
		// bad token still answers an error status so crawlers and clients
		// never treat garbage as success.
		return htmlResponse(400, t("invalidTitle"), `<p>${t("invalidBody")}</p>${backToAccount}`, lang);
	}
	return htmlResponse(
		200,
		t("confirmedTitle"),
		`<p>${t("confirmedBody")}</p>${backToAccount}`,
		lang,
	);
}

export async function GET(
	request: Request,
	{ params }: { params: Promise<{ lang: string }> },
): Promise<Response> {
	const { lang } = await params;
	if (!isLang(lang)) {
		return new Response("Not found", { status: 404 });
	}
	return flip(request, lang);
}

/**
 * RFC 8058 one-click: the digest carries
 * `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, so mailbox clients
 * POST this same URL without opening it. 200 on success (empty body);
 * 403 for an invalid token.
 */
export async function POST(
	request: Request,
	{ params }: { params: Promise<{ lang: string }> },
): Promise<Response> {
	const { lang } = await params;
	if (!isLang(lang)) {
		return new Response(null, { status: 404 });
	}
	const db = await getDbAsync();
	const { env } = await getCloudflareContext({ async: true });
	const outcome = await unsubscribeByToken(db, readToken(request), unsubscribeKey(env));
	return new Response(null, { status: outcome.ok ? 200 : 403 });
}
