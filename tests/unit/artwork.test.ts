import { describe, expect, it } from "vitest";
import { coverOgUrl, coverUrl } from "../../src/lib/player/artwork";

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
