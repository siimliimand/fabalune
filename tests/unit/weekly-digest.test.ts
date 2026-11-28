import { describe, expect, it } from "vitest";
import {
	buildWeeklyDigest,
	DIGEST_SITE_NAME,
	type DigestStoryLink,
	unsubscribeUrl,
} from "../../src/lib/email/weekly";

const ORIGIN = "https://staging.fabaluna.com";
const TOKEN = "abc.def";

const STORIES: DigestStoryLink[] = [
	{ title: "The Three Little Pigs", slug: "the-three-little-pigs" },
	{ title: "The Sleepy Train", slug: "the-sleepy-train" },
	{ title: "Cinderella", slug: "cinderella" },
];

function build(stories: DigestStoryLink[] = STORIES) {
	return buildWeeklyDigest({
		email: "reader@example.com",
		lang: "en",
		stories,
		origin: ORIGIN,
		unsubscribeToken: TOKEN,
	});
}

describe("buildWeeklyDigest (task 2.3)", () => {
	it("features each story with a link to its public page", () => {
		const message = build();
		for (const story of STORIES) {
			const url = `${ORIGIN}/en/stories/${story.slug}`;
			expect(message.html).toContain(`href="${url}"`);
			expect(message.html).toContain(story.title);
			expect(message.text).toContain(url);
			expect(message.text).toContain(story.title);
		}
	});

	it("addresses the recipient and adapts the subject to the count", () => {
		expect(build().to).toBe("reader@example.com");
		expect(build().subject).toContain("3 new stories");
		expect(build([STORIES[0]]).subject).toBe(`A new story this week — ${DIGEST_SITE_NAME}`);
	});

	it("carries the RFC 8058 one-click headers over the unsubscribe URL", () => {
		const message = build();
		const url = unsubscribeUrl(ORIGIN, "en", TOKEN);
		expect(url).toBe(`${ORIGIN}/en/unsubscribe?token=${TOKEN}`);
		expect(message.headers["List-Unsubscribe"]).toBe(`<${url}>`);
		expect(message.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
	});

	it("puts the disclosure and the unsubscribe link in BOTH bodies", () => {
		const message = build();
		const footer = "narrated by AI voices and human-reviewed";
		expect(message.html).toContain(footer);
		expect(message.html).toContain("Unsubscribe</a>");
		expect(message.text).toContain(footer);
		expect(message.text).toContain(`Unsubscribe: ${ORIGIN}/en/unsubscribe?token=${TOKEN}`);
	});

	it("escapes story titles for HTML contexts", () => {
		const message = build([{ title: 'The "<Brave>" Tailor & Co', slug: "brave-tailor" }]);
		expect(message.html).toContain("The &quot;&lt;Brave&gt;&quot; Tailor &amp; Co");
		expect(message.html).not.toContain("<Brave>");
		// The URL encodes the slug; plain text keeps it readable.
		expect(message.text).toContain(`${ORIGIN}/en/stories/brave-tailor`);
	});

	it("renders whatever cap the caller passed (the query caps at three)", () => {
		const five = build([
			...STORIES,
			{ title: "Fourth", slug: "fourth" },
			{ title: "Fifth", slug: "fifth" },
		]);
		expect(five.html).toContain("Fifth");
	});
});
