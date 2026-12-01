import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getTranslations } from "next-intl/server";

import { getDbAsync } from "@/db/client";
import { unsubscribeByToken } from "@/lib/email/unsubscribe";
import { unsubscribeKey, verifyUnsubscribeToken } from "@/lib/email/unsubscribe-token";
import { isLang } from "@/lib/languages";

// The digest's signed link lands here signed-out, so the handler is dynamic
// per request (the sitemap/feed precedent) and reads the query parameter —
// the C11 lesson's route-handler twin (route handlers ARE dynamic; the
// export documents the intent).
export const dynamic = "force-dynamic";

/**
 * Route HANDLER, not a page: the segment must serve GET (the link — render
 * the confirmation the browser flow asks for, harden-review-findings 2.3)
 * AND POST (the flip itself), and an App Router segment cannot hold
 * page.tsx and route.ts together. POST carries BOTH the RFC 8058 one-click
 * from mailbox clients and the confirmation form's submit; it deliberately
 * skips the shared same-origin gate (src/lib/auth/same-origin.ts): mailbox
 * clients POST from their own infrastructure, and the signed bearer token
 * is the whole authorization — its power is bounded (it can only turn the
 * weekly email OFF). The HTML is a standalone minimal document: a
 * functional confirmation, noindex by header (the metadata route is
 * unavailable here) and by the crawler policy's language-wildcard disallow
 * of this path.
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

/**
 * GET renders the confirmation the browser flow asks for — a valid token
 * shows the form, a bad one the error page; nothing is flipped here. A
 * token whose account is gone still shows the form: the flip is a no-op
 * that answers success (no account-existence disclosure).
 */
export async function GET(
	request: Request,
	{ params }: { params: Promise<{ lang: string }> },
): Promise<Response> {
	const { lang } = await params;
	if (!isLang(lang)) {
		return new Response("Not found", { status: 404 });
	}
	const t = await getTranslations({ locale: lang, namespace: "unsubscribe" });
	const { env } = await getCloudflareContext({ async: true });
	const backToAccount = `<p style="margin-top:1rem"><a href="/${lang}/account">${t("backToAccount")}</a></p>`;

	const token = readToken(request);
	const valid = (await verifyUnsubscribeToken(token, unsubscribeKey(env))) !== null;
	if (!valid) {
		// Bearer-link risk is bounded (the token only turns email OFF), but a
		// bad token still answers an error status so crawlers and clients
		// never treat garbage as success.
		return htmlResponse(400, t("invalidTitle"), `<p>${t("invalidBody")}</p>${backToAccount}`, lang);
	}

	// method="post" with no action re-submits this very URL — token query
	// included — so the form needs no script and carries no state.
	const form = `<form method="post" style="margin-top:1.5rem"><button type="submit" style="font:inherit;padding:0.5rem 1.25rem;cursor:pointer">${t("confirmButton")}</button></form>`;
	return htmlResponse(
		200,
		t("confirmTitle"),
		`<p>${t("confirmBody")}</p>${form}${backToAccount}`,
		lang,
	);
}

/**
 * The flip: the confirmation form's submit AND the RFC 8058 one-click —
 * the digest carries `List-Unsubscribe-Post: List-Unsubscribe=One-Click`,
 * so mailbox clients POST this same URL without opening it. RFC 8058 (§6)
 * requires that POST to carry the literal `List-Unsubscribe=One-Click`
 * body; the confirmation form's submit has an empty body. That difference
 * picks the answer: a mailbox client gets the bare status code, the
 * browser the full page.
 */
export async function POST(
	request: Request,
	{ params }: { params: Promise<{ lang: string }> },
): Promise<Response> {
	const { lang } = await params;
	if (!isLang(lang)) {
		return new Response(null, { status: 404 });
	}
	const mailboxClient = (await request.text()).includes("List-Unsubscribe=One-Click");

	const t = await getTranslations({ locale: lang, namespace: "unsubscribe" });
	const db = await getDbAsync();
	const { env } = await getCloudflareContext({ async: true });
	const outcome = await unsubscribeByToken(db, readToken(request), unsubscribeKey(env));
	const backToAccount = `<p style="margin-top:1rem"><a href="/${lang}/account">${t("backToAccount")}</a></p>`;

	if (!outcome.ok) {
		// Bearer-link risk is bounded (the token only turns email OFF), but a
		// bad token still answers an error status so crawlers and clients
		// never treat garbage as success.
		return mailboxClient
			? new Response(null, { status: 403 })
			: htmlResponse(400, t("invalidTitle"), `<p>${t("invalidBody")}</p>${backToAccount}`, lang);
	}
	if (mailboxClient) {
		// Empty body — the mailbox client reads only the status.
		return new Response(null, { status: 200 });
	}
	return htmlResponse(
		200,
		t("confirmedTitle"),
		`<p>${t("confirmedBody")}</p>${backToAccount}`,
		lang,
	);
}
