import { describe, expect, it } from "vitest";
import {
	PODCAST_CATEGORY,
	PODCAST_COPYRIGHT,
	PODCAST_SUBCATEGORY,
	type PodcastChannel,
	type PodcastItemEntry,
	podcastArtPath,
	podcastFeedItems,
	podcastFeedXml,
} from "../../src/lib/seo/podcast-feed";

const T_OLDER = Date.parse("2026-03-01T00:00:00Z");
const T_NEWER = Date.parse("2026-05-01T00:00:00Z");

/** A query-layer-shaped entry, overridable per test. */
const entry = (over: Partial<PodcastItemEntry> = {}): PodcastItemEntry => ({
	title: "The Three Little Pigs",
	slug: "the-three-little-pigs",
	summary: "Three pigs build houses; a wolf huffs.",
	pubDate: T_NEWER,
	durationSeconds: 329,
	bytes: 4_000_000,
	r2Key: "en/the-three-little-pigs/ch1-v1.mp3",
	coverVersion: null,
	...over,
});

const channel = (over: Partial<PodcastChannel> = {}): PodcastChannel => ({
	title: "Fabaluna — Classic Stories for Children",
	link: "https://fabaluna.com/en",
	feedUrl: "https://fabaluna.com/en/podcast.xml",
	description: "Classic tales retold for children, narrated with AI voices.",
	artUrl: "https://fabaluna.com/podcast-art-en.png",
	ownerName: "Fabaluna",
	ownerEmail: "hello@fabaluna.com",
	language: "en",
	category: PODCAST_CATEGORY,
	subcategory: PODCAST_SUBCATEGORY,
	copyright: PODCAST_COPYRIGHT,
	...over,
});

const TEMPLATE = "{summary}\n\nRead and listen at {url}";

describe("podcastFeedItems", () => {
	it("composes the page address, enclosure and template-filled description", () => {
		const [item] = podcastFeedItems(
			"https://fabaluna.com",
			"en",
			"https://audio.example.com",
			TEMPLATE,
			[entry()],
		);
		expect(item?.pageUrl).toBe("https://fabaluna.com/en/stories/the-three-little-pigs");
		expect(item?.description).toBe(
			`${entry().summary}\n\nRead and listen at https://fabaluna.com/en/stories/the-three-little-pigs`,
		);
		expect(item?.enclosureUrl).toBe(
			"https://audio.example.com/en/the-three-little-pigs/ch1-v1.mp3",
		);
		expect(item?.enclosureBytes).toBe(4_000_000);
		expect(item?.durationSeconds).toBe(329);
	});

	it("serializes RFC-822 dates (the form RSS pubDate requires)", () => {
		const [item] = podcastFeedItems("https://fabaluna.com", "en", "", TEMPLATE, [entry()]);
		expect(item?.pubDate).toBe("Fri, 01 May 2026 00:00:00 GMT");
	});

	it("orders episodes newest-first regardless of input order", () => {
		const items = podcastFeedItems("https://fabaluna.com", "en", "", TEMPLATE, [
			entry({ slug: "older", pubDate: T_OLDER }),
			entry({ slug: "newer", pubDate: T_NEWER }),
		]);
		expect(items.map((item) => item.pageUrl.endsWith("newer"))).toEqual([true, false]);
	});

	it("composes the episode art from the published cover's 1400 JPEG", () => {
		const [withCover, withoutCover] = podcastFeedItems(
			"https://fabaluna.com",
			"en",
			"https://media.example.com",
			TEMPLATE,
			[entry({ coverVersion: 3 }), entry({ slug: "no-cover", pubDate: T_OLDER })],
		);
		expect(withCover?.imageUrl).toBe(
			"https://media.example.com/covers/en/the-three-little-pigs-1400.jpg?v=3",
		);
		// No published cover → no episode art (apps fall back to the channel's).
		expect(withoutCover?.imageUrl).toBeNull();
	});

	it("drops an entry whose r2 key fails the stream route's schema", () => {
		// A corrupt key must never emit a junk enclosure (design decision 4).
		const items = podcastFeedItems("https://fabaluna.com", "en", "", TEMPLATE, [
			entry({ r2Key: "../escape/ch1.mp3" }),
			entry({ r2Key: "en/ok/ch1-v1.mp3" }),
		]);
		expect(items).toHaveLength(1);
		expect(items[0]?.enclosureUrl).toBe("/en/ok/ch1-v1.mp3");
	});
});

describe("podcastFeedXml", () => {
	it("opens with the RSS 2.0 root carrying the iTunes namespace", () => {
		const xml = podcastFeedXml(channel(), []);
		expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
		expect(xml).toContain(
			'<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:podcast="https://podcastindex.org/namespace/1.0">',
		);
	});

	it("emits the directory-required channel fields", () => {
		const xml = podcastFeedXml(channel(), []);
		expect(xml).toContain("<channel>");
		expect(xml).toContain("<title>Fabaluna — Classic Stories for Children</title>");
		expect(xml).toContain("<link>https://fabaluna.com/en</link>");
		expect(xml).toContain("<language>en</language>");
		expect(xml).toContain("<itunes:author>Fabaluna</itunes:author>");
		expect(xml).toContain("<itunes:type>episodic</itunes:type>");
		expect(xml).toContain("<itunes:owner>");
		expect(xml).toContain("<itunes:name>Fabaluna</itunes:name>");
		expect(xml).toContain("<itunes:email>hello@fabaluna.com</itunes:email>");
		expect(xml).toContain('<itunes:image href="https://fabaluna.com/podcast-art-en.png"/>');
		expect(xml).toContain(
			'<atom:link href="https://fabaluna.com/en/podcast.xml" rel="self" type="application/rss+xml"/>',
		);
		expect(xml).toContain("<copyright>© 2026 Fabaluna</copyright>");
		expect(xml).toContain('<podcast:locked owner="hello@fabaluna.com">yes</podcast:locked>');
		expect(xml).toContain('<itunes:category text="Kids &amp; Family">');
		expect(xml).toContain('<itunes:category text="Stories for Children"/>');
		expect(xml).toContain("<itunes:explicit>false</itunes:explicit>");
	});

	it("serves a valid empty channel before content exists", () => {
		const xml = podcastFeedXml(channel(), []);
		expect(xml).not.toContain("<item>");
		expect(xml.trimEnd().endsWith("</rss>")).toBe(true);
	});

	it("maps an item: guid permalink, pubDate, enclosure, duration", () => {
		const xml = podcastFeedXml(
			channel(),
			podcastFeedItems("https://fabaluna.com", "en", "", TEMPLATE, [entry()]),
		);
		expect(xml).toContain("<item>");
		expect(xml).toContain("<title>The Three Little Pigs</title>");
		expect(xml).toContain(
			'<guid isPermaLink="true">https://fabaluna.com/en/stories/the-three-little-pigs</guid>',
		);
		expect(xml).toContain("<link>https://fabaluna.com/en/stories/the-three-little-pigs</link>");
		expect(xml).toContain("<pubDate>Fri, 01 May 2026 00:00:00 GMT</pubDate>");
		expect(xml).toContain(
			'<enclosure url="/en/the-three-little-pigs/ch1-v1.mp3" length="4000000" type="audio/mpeg"/>',
		);
		expect(xml).toContain("<itunes:duration>329</itunes:duration>");
		expect(xml).toContain("<itunes:episodeType>full</itunes:episodeType>");
		// Channel + item both carry explicit=false.
		expect(xml.match(/<itunes:explicit>false<\/itunes:explicit>/g)).toHaveLength(2);
		// No published cover: the item carries no art of its own.
		expect(xml.match(/<itunes:image /g)).toHaveLength(1);
	});

	it("emits the episode art when the tale has a published cover", () => {
		const xml = podcastFeedXml(
			channel(),
			podcastFeedItems("https://fabaluna.com", "en", "https://media.example.com", TEMPLATE, [
				entry({ coverVersion: 2 }),
			]),
		);
		expect(xml).toContain(
			'\t\t\t<itunes:image href="https://media.example.com/covers/en/the-three-little-pigs-1400.jpg?v=2"/>',
		);
	});

	it("names one channel art file per language", () => {
		expect(podcastArtPath("en")).toBe("/podcast-art-en.png");
		expect(podcastArtPath("de")).toBe("/podcast-art-de.png");
	});

	it("escapes markup characters in item text and keeps the disclosure readable", () => {
		const xml = podcastFeedXml(
			channel(),
			podcastFeedItems("https://fabaluna.com", "en", "", TEMPLATE, [
				entry({ title: `Tom & "the" <Wolf>'s' Tale`, summary: "Narrated by AI voices." }),
			]),
		);
		expect(xml).toContain("Tom &amp; &quot;the&quot; &lt;Wolf&gt;&apos;s&apos; Tale");
		// The disclosure scenario reads the description text; escaping keeps it.
		expect(xml).toContain("Narrated by AI voices.");
	});
});
