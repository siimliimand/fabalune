import { describe, expect, it } from "vitest";
import { socialMetadata } from "../../src/lib/seo/page-metadata";

describe("socialMetadata feed autodiscovery", () => {
	it("announces the page language's podcast feed", () => {
		const meta = socialMetadata({
			origin: "https://fabaluna.com",
			path: "/de",
			title: "t",
			description: "d",
			lang: "de",
		});
		expect(meta.alternates?.types).toEqual({
			"application/rss+xml": "https://fabaluna.com/de/podcast.xml",
		});
	});
});
