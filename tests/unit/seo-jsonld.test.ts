import { describe, expect, it } from "vitest";
import {
	AI_NARRATION_READBY,
	audiobookNode,
	breadcrumbNode,
	chapterAudiobookNode,
	iso8601Duration,
	organizationNode,
	serializeJsonLd,
	websiteNode,
} from "../../src/lib/seo/jsonld";

describe("iso8601Duration", () => {
	it("formats whole seconds into ISO 8601", () => {
		expect(iso8601Duration(30)).toBe("PT30S");
		expect(iso8601Duration(60)).toBe("PT1M");
		expect(iso8601Duration(720)).toBe("PT12M");
		expect(iso8601Duration(3661)).toBe("PT1H1M1S");
		expect(iso8601Duration(3600)).toBe("PT1H");
	});

	it("yields null for unknown durations", () => {
		expect(iso8601Duration(null)).toBeNull();
		expect(iso8601Duration(undefined)).toBeNull();
		expect(iso8601Duration(0)).toBeNull();
		expect(iso8601Duration(-5)).toBeNull();
	});
});

describe("audiobookNode", () => {
	it("carries the story fields and the AI-narration disclosure", () => {
		const node = audiobookNode({
			name: "The Three Little Pigs",
			description: "A bedtime retelling.",
			inLanguage: "en",
			url: "https://fabaluna.com/en/stories/seed-the-three-little-pigs",
			author: "L. Frank Baum",
			durationSeconds: 720,
			isAccessibleForFree: true,
		});
		expect(node["@type"]).toBe("Audiobook");
		expect(node.name).toBe("The Three Little Pigs");
		expect(node.inLanguage).toBe("en");
		expect(node.url).toContain("https://fabaluna.com");
		expect(node.author).toEqual({ "@type": "Person", name: "L. Frank Baum" });
		expect(node.readBy).toEqual({ "@type": "Person", name: AI_NARRATION_READBY });
		expect(node.duration).toBe("PT12M");
		expect(node.isAccessibleForFree).toBe(true);
	});

	it("omits the author and duration when unknown — never invents one", () => {
		const node = audiobookNode({
			name: "Anon",
			description: "d",
			inLanguage: "en",
			url: "https://fabaluna.com/en/stories/anon",
			author: null,
			durationSeconds: null,
			isAccessibleForFree: false,
		});
		expect("author" in node).toBe(false);
		expect("duration" in node).toBe(false);
		expect(node.isAccessibleForFree).toBe(false);
	});
});

describe("audiobookNode attribution (fix-site-review-findings 3.1)", () => {
	const full = audiobookNode({
		name: "Snow White",
		description: "A retelling.",
		inLanguage: "de",
		url: "https://fabaluna.com/de/geschichten/schneewittchen",
		author: "Brüder Grimm",
		durationSeconds: 480,
		isAccessibleForFree: true,
		origin: "https://fabaluna.com",
		datePublished: "2026-11-30T00:00:00.000Z",
		dateModified: "2026-12-01T00:00:00.000Z",
		ageMin: 4,
		ageMax: 8,
		genre: "Klassische Kindergeschichte",
		basedOn: { name: "Kinder- und Hausmärchen", author: "Brüder Grimm" },
		editor: "Siim",
		reviewer: "Sandmann",
		narrationStatement: "Gelesen von KI-Stimmen.",
	});

	it("names publisher, dates, audience, source, people and states the AI narration in text", () => {
		expect(full.publisher).toEqual({
			"@type": "Organization",
			"@id": "https://fabaluna.com/#organization",
			name: "Fabaluna",
			url: "https://fabaluna.com",
		});
		expect(full.datePublished).toBe("2026-11-30T00:00:00.000Z");
		expect(full.dateModified).toBe("2026-12-01T00:00:00.000Z");
		expect(full.typicalAgeRange).toBe("4-8");
		expect(full.audience).toEqual({
			"@type": "PeopleAudience",
			suggestedMinAge: 4,
			suggestedMaxAge: 8,
		});
		expect(full.genre).toBe("Klassische Kindergeschichte");
		expect(full.isBasedOn).toEqual({
			"@type": "CreativeWork",
			name: "Kinder- und Hausmärchen",
			author: { "@type": "Person", name: "Brüder Grimm" },
		});
		expect(full.editor).toEqual({ "@type": "Person", name: "Siim" });
		expect(full.contributor).toMatchObject({ "@type": "Person", name: "Sandmann" });
		expect(full.description).toBe("A retelling. Gelesen von KI-Stimmen.");
		expect(full.readBy).toEqual({ "@type": "Person", name: AI_NARRATION_READBY });
	});

	it("omits what is unknown — never invents it", () => {
		const bare = audiobookNode({
			name: "Anon",
			description: "d",
			inLanguage: "en",
			url: "https://fabaluna.com/en/stories/anon",
			author: null,
			durationSeconds: null,
			isAccessibleForFree: true,
		});
		for (const key of [
			"publisher",
			"datePublished",
			"dateModified",
			"typicalAgeRange",
			"audience",
			"genre",
			"isBasedOn",
			"editor",
			"contributor",
		]) {
			expect(key in bare).toBe(false);
		}
	});
});

describe("chapterAudiobookNode", () => {
	it("names the episode, its book and the disclosure", () => {
		const node = chapterAudiobookNode({
			name: "Chapter 1: The Cyclone",
			partOf: { name: "The Wonderful Wizard of Oz", url: "https://fabaluna.com/en/stories/oz" },
			inLanguage: "en",
			url: "https://fabaluna.com/en/stories/oz/1",
			durationSeconds: 30,
			isAccessibleForFree: true,
		});
		expect(node["@type"]).toBe("Audiobook");
		expect(node.partOf).toEqual({
			"@type": "Audiobook",
			name: "The Wonderful Wizard of Oz",
			url: "https://fabaluna.com/en/stories/oz",
		});
		expect(node.readBy).toEqual({ "@type": "Person", name: AI_NARRATION_READBY });
		expect(node.duration).toBe("PT30S");
	});
});

describe("cover image (add-story-covers 5.3)", () => {
	const image = {
		contentUrl: "https://pub-x.r2.dev/covers/en/oz-1200.webp?v=2",
		caption: "Dorothy and Toto on the yellow brick road",
	};
	const audiobook = {
		name: "Oz",
		description: "d",
		inLanguage: "en",
		url: "https://fabaluna.com/en/stories/oz",
		author: null,
		durationSeconds: null,
		isAccessibleForFree: true,
	};

	it("adds an ImageObject to the audiobook node when a cover is published", () => {
		expect(audiobookNode({ ...audiobook, image }).image).toEqual({
			"@type": "ImageObject",
			contentUrl: image.contentUrl,
			width: 1200,
			height: 1200,
			caption: image.caption,
		});
	});

	it("omits the image field without a cover", () => {
		expect("image" in audiobookNode({ ...audiobook, image: null })).toBe(false);
		expect("image" in audiobookNode(audiobook)).toBe(false);
	});

	it("adds the resolved image to the chapter node and drops it from the JSON when absent", () => {
		const input = {
			name: "Ch 1",
			partOf: { name: "Oz", url: "https://fabaluna.com/en/stories/oz" },
			inLanguage: "en",
			url: "https://fabaluna.com/en/stories/oz/1",
			durationSeconds: null,
			isAccessibleForFree: true,
		};
		expect(chapterAudiobookNode({ ...input, image }).image).toMatchObject({
			"@type": "ImageObject",
			width: 1200,
		});
		expect(serializeJsonLd(chapterAudiobookNode(input))).not.toContain("image");
	});
});

describe("breadcrumbNode", () => {
	it("positions items from 1 and absolutizes the hrefs", () => {
		const node = breadcrumbNode("https://fabaluna.com", [
			{ label: "Home", href: "/en" },
			{ label: "Stories", href: "/en/stories" },
			{ label: "Pigs", href: "/en/stories/pigs" },
		]);
		const list = node.itemListElement as Array<Record<string, unknown>>;
		expect(list.map((item) => item.position)).toEqual([1, 2, 3]);
		expect(list.map((item) => item.name)).toEqual(["Home", "Stories", "Pigs"]);
		expect(list[2]?.item).toBe("https://fabaluna.com/en/stories/pigs");
	});
});

describe("websiteNode and organizationNode", () => {
	it("carry the site identity", () => {
		const website = websiteNode({ url: "https://fabaluna.com/en", inLanguage: "en" });
		expect(website["@type"]).toBe("WebSite");
		expect(website.inLanguage).toBe("en");
		const org = organizationNode({ url: "https://fabaluna.com", description: "Classic stories." });
		expect(org["@type"]).toBe("Organization");
		expect(org["@id"]).toBe("https://fabaluna.com/#organization");
		expect(org.url).toBe("https://fabaluna.com");
	});
});

describe("serializeJsonLd", () => {
	it("scrubs < so no tag can open inside the script", () => {
		const serialized = serializeJsonLd({ name: "</script><b>evil" });
		expect(serialized).not.toContain("</script>");
		expect(serialized).toContain("\\u003c/script>");
		// Still valid JSON after unescaping.
		expect(JSON.parse(serialized.replaceAll("\\u003c", "<"))).toEqual({
			name: "</script><b>evil",
		});
	});
});
