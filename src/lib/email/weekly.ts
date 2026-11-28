/**
 * The weekly digest's CONTENT (add-weekly-email task 2.3, design decision
 * 4): pure — recipients and stories in, message fields out. No fetch, no
 * db, no time: the orchestrator (resend.ts) decides those. Unit tests pin
 * the content and the headers.
 *
 * The content strings live here in ENGLISH (design decision 8): the digest
 * is per language — English is the only enabled one — and per-language
 * templates arrive with the markets that need them.
 *
 * Privacy exact (plan §9): plain links only — no tracking pixels, no
 * click-tracking, no remote images. Every footer carries the AI-narration
 * disclosure (EU AI Act Art. 50) and the one-step unsubscribe link; the
 * RFC 8058 headers let mailbox one-click buttons do the same without
 * opening the email.
 */

import { siteUrl } from "../seo/site-url";

/** The site name in email contexts. */
export const DIGEST_SITE_NAME = "Fabaluna";

/** One story as the digest features it: title + its public address. */
export type DigestStoryLink = {
	title: string;
	/** The public page path segment, e.g. "the-three-little-pigs". */
	slug: string;
};

export type WeeklyDigestInput = {
	/** The recipient's address. */
	email: string;
	/** The digest language (the story language). */
	lang: string;
	/** The newly published stories, newest first, already capped at three. */
	stories: DigestStoryLink[];
	/** The site origin for the story + unsubscribe links. */
	origin: string;
	/** The signed one-step unsubscribe token. */
	unsubscribeToken: string;
};

/** The message fields the Resend send API takes (plus our headers). */
export type OutboundEmail = {
	to: string;
	subject: string;
	html: string;
	text: string;
	headers: Record<string, string>;
};

/** Escape a value for HTML text and attribute contexts. */
function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

/** The absolute unsubscribe address carried by the link and the headers. */
export function unsubscribeUrl(origin: string, lang: string, token: string): string {
	return siteUrl(origin, `/${lang}/unsubscribe?token=${encodeURIComponent(token)}`);
}

/**
 * Build one user's digest email: one subject, an html and a text body
 * featuring the stories (each linking to its public page), and a footer
 * with the disclosure + unsubscribe link in BOTH bodies.
 */
export function buildWeeklyDigest(input: WeeklyDigestInput): OutboundEmail {
	const { email, lang, stories, origin, unsubscribeToken } = input;

	const storyLinks = stories.map((story) => ({
		title: story.title,
		url: siteUrl(origin, `/${lang}/stories/${encodeURIComponent(story.slug)}`),
	}));

	const unsubscribe = unsubscribeUrl(origin, lang, unsubscribeToken);
	const footer = `${DIGEST_SITE_NAME} stories are narrated by AI voices and human-reviewed.`;

	const subject =
		storyLinks.length === 1
			? `A new story this week — ${DIGEST_SITE_NAME}`
			: `${storyLinks.length} new stories this week — ${DIGEST_SITE_NAME}`;

	const html = [
		"<p>Since your last visit, these stories joined the bedtime shelf:</p>",
		"<ul>",
		...storyLinks.map(
			(story) => `<li><a href="${escapeHtml(story.url)}">${escapeHtml(story.title)}</a></li>`,
		),
		"</ul>",
		"<p>Happy listening.</p>",
		`<p style="color:#666;font-size:0.85rem">${footer}<br>`,
		`<a href="${escapeHtml(unsubscribe)}">Unsubscribe</a></p>`,
	].join("\n");

	const text = [
		"Since your last visit, these stories joined the bedtime shelf:",
		...storyLinks.map((story) => `- ${story.title}: ${story.url}`),
		"",
		"Happy listening.",
		"",
		footer,
		`Unsubscribe: ${unsubscribe}`,
	].join("\n");

	return {
		to: email,
		subject,
		html,
		text,
		headers: {
			"List-Unsubscribe": `<${unsubscribe}>`,
			"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
		},
	};
}
