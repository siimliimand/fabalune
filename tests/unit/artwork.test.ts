import { describe, expect, it } from "vitest";
import {
	coverAssetUrl,
	coverOgUrl,
	coverUrl,
	coverUrlsFor,
	listingCover,
	resolvePublishedCover,
} from "../../src/lib/player/artwork";

describe("coverUrl (player artwork)", () => {
	it("composes the 512 webp over the public audio base", () => {
		expect(coverUrl("https://pub-x.r2.dev", "en", "seed-pigs")).toBe(
			"https://pub-x.r2.dev/covers/en/seed-pigs-512.webp",
		);
	});

	it("tolerates a trailing slash and an unset base", () => {
		expect(coverUrl("https://pub-x.r2.dev/", "en", "seed-pigs")).toBe(
			"https://pub-x.r2.dev/covers/en/seed-pigs-512.webp",
		);
		expect(coverUrl(null, "en", "seed-pigs")).toBeNull();
		expect(coverUrl("   ", "en", "seed-pigs")).toBeNull();
	});

	it("rejects corrupt segments", () => {
		expect(coverUrl("https://pub-x.r2.dev", "EN", "seed-pigs")).toBeNull();
		expect(coverUrl("https://pub-x.r2.dev", "en", "../secret")).toBeNull();
		expect(coverUrl("https://pub-x.r2.dev", "en", "seed_pigs")).toBeNull();
	});
});

describe("coverOgUrl (add-seo-base task 1.6)", () => {
	it("composes the OG jpeg in the same covers/ tree", () => {
		expect(coverOgUrl("https://pub-x.r2.dev", "en", "seed-pigs")).toBe(
			"https://pub-x.r2.dev/covers/en/seed-pigs-og.jpg",
		);
	});

	it("is null until the base is configured or segments are corrupt", () => {
		expect(coverOgUrl(undefined, "en", "seed-pigs")).toBeNull();
		expect(coverOgUrl("https://pub-x.r2.dev", "de", "drops..")).toBeNull();
	});
});

describe("versioned cover URLs (add-story-covers decision 8)", () => {
	const BASE = "https://pub-x.r2.dev";

	it("appends ?v=<version> to the 512 and og URLs", () => {
		expect(coverUrl(BASE, "en", "seed-pigs", 3)).toBe(`${BASE}/covers/en/seed-pigs-512.webp?v=3`);
		expect(coverOgUrl(BASE, "en", "seed-pigs", 3)).toBe(`${BASE}/covers/en/seed-pigs-og.jpg?v=3`);
	});

	it("treats an explicit null version as no published cover", () => {
		expect(coverUrl(BASE, "en", "seed-pigs", null)).toBeNull();
		expect(coverOgUrl(BASE, "en", "seed-pigs", null)).toBeNull();
	});

	it("builds every size, with the episode segment for an episode", () => {
		expect(coverAssetUrl(BASE, "en", "oz", "1200", { version: 2 })).toBe(
			`${BASE}/covers/en/oz-1200.webp?v=2`,
		);
		expect(coverAssetUrl(BASE, "de", "oz", "1400", { version: 1 })).toBe(
			`${BASE}/covers/de/oz-1400.jpg?v=1`,
		);
		expect(coverAssetUrl(BASE, "en", "oz", "1200", { version: 5, episode: 3 })).toBe(
			`${BASE}/covers/en/oz-e03-1200.webp?v=5`,
		);
	});

	it("returns null for no version, unset base, corrupt segments or a bad episode", () => {
		expect(coverAssetUrl(BASE, "en", "oz", "1200", { version: null })).toBeNull();
		expect(coverAssetUrl(BASE, "en", "oz", "1200", { version: undefined })).toBeNull();
		expect(coverAssetUrl(BASE, "en", "oz", "1200", { version: 0 })).toBeNull();
		expect(coverAssetUrl(null, "en", "oz", "1200", { version: 1 })).toBeNull();
		expect(coverAssetUrl(BASE, "EN", "oz", "1200", { version: 1 })).toBeNull();
		expect(coverAssetUrl(BASE, "en", "../x", "1200", { version: 1 })).toBeNull();
		expect(coverAssetUrl(BASE, "en", "oz", "1200", { version: 1, episode: 1000 })).toBeNull();
	});
});

describe("resolvePublishedCover (fallback chain)", () => {
	const none = { coverVersion: null, coverAlt: null };
	const book = { coverVersion: 2, coverAlt: "Book alt" };
	const ep = { coverVersion: 4, coverAlt: "Episode alt" };
	const base = { lang: "en", slug: "oz", fallbackAlt: "Oz — Chapter 1" };

	it("a story with a cover resolves to it", () => {
		expect(resolvePublishedCover({ ...base, story: book })).toEqual({
			lang: "en",
			slug: "oz",
			episode: null,
			version: 2,
			alt: "Book alt",
		});
	});

	it("a story without a cover resolves to null (default card, no image)", () => {
		expect(resolvePublishedCover({ ...base, story: none })).toBeNull();
	});

	it("an episode prefers its own cover", () => {
		const cover = resolvePublishedCover({
			...base,
			story: book,
			episode: { number: 1, cover: ep },
		});
		expect(cover).toMatchObject({ episode: 1, version: 4, alt: "Episode alt" });
	});

	it("an episode without its own cover falls back to the book cover", () => {
		const cover = resolvePublishedCover({
			...base,
			story: book,
			episode: { number: 2, cover: none },
		});
		expect(cover).toMatchObject({ episode: null, version: 2, alt: "Book alt" });
	});

	it("an episode with neither resolves to null", () => {
		expect(
			resolvePublishedCover({ ...base, story: none, episode: { number: 2, cover: none } }),
		).toBeNull();
	});

	it("uses the fallback alt when a published row has no alt", () => {
		const cover = resolvePublishedCover({
			...base,
			story: { coverVersion: 1, coverAlt: null },
		});
		expect(cover?.alt).toBe("Oz — Chapter 1");
	});
});

describe("coverUrlsFor", () => {
	const BASE = "https://pub-x.r2.dev";

	it("yields the 1200, og and 512 URLs of the resolved file set", () => {
		const urls = coverUrlsFor(BASE, {
			lang: "en",
			slug: "oz",
			episode: 3,
			version: 7,
			alt: "An alt",
		});
		expect(urls).toEqual({
			large: `${BASE}/covers/en/oz-e03-1200.webp?v=7`,
			og: `${BASE}/covers/en/oz-e03-og.jpg?v=7`,
			artwork: `${BASE}/covers/en/oz-e03-512.webp?v=7`,
			srcSet: `${BASE}/covers/en/oz-e03-512.webp?v=7 512w, ${BASE}/covers/en/oz-e03-768.webp?v=7 768w, ${BASE}/covers/en/oz-e03-1200.webp?v=7 1200w`,
			alt: "An alt",
		});
	});

	it("is null without a cover or without a base", () => {
		expect(coverUrlsFor(BASE, null)).toBeNull();
		expect(
			coverUrlsFor(null, { lang: "en", slug: "oz", episode: null, version: 1, alt: "x" }),
		).toBeNull();
	});
});

describe("listingCover (add-story-covers decision 11)", () => {
	const base = "https://pub-x.r2.dev";

	it("is the versioned 512 WebP with the approved alt text", () => {
		expect(
			listingCover(
				base,
				"en",
				"snow-white",
				{ coverVersion: 2, coverAlt: "Snow White at the table" },
				"Snow White",
			),
		).toEqual({
			src: "https://pub-x.r2.dev/covers/en/snow-white-512.webp?v=2",
			alt: "Snow White at the table",
		});
	});

	it("has no src (placeholder tile) without a published cover or a base", () => {
		expect(
			listingCover(base, "en", "snow-white", { coverVersion: null, coverAlt: null }, "Snow White"),
		).toEqual({
			src: null,
			alt: "Snow White",
		});
		expect(
			listingCover(null, "en", "snow-white", { coverVersion: 1, coverAlt: "x" }, "Snow White").src,
		).toBeNull();
	});

	it("falls back to the title when a published cover has no alt", () => {
		expect(
			listingCover(base, "de", "rotkaeppchen", { coverVersion: 1, coverAlt: "  " }, "Rotkäppchen")
				.alt,
		).toBe("Rotkäppchen");
	});
});
