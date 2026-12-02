import { describe, expect, it } from "vitest";
import { HUBS, hubBySlug, hubPath } from "../../src/lib/hubs";
import { itemListNode } from "../../src/lib/seo/jsonld";

describe("hubs", () => {
	it("resolves each hub by its per-language slug and builds localized paths", () => {
		for (const hub of HUBS) {
			expect(hubBySlug("en", hub.slugs.en)).toBe(hub);
			expect(hubBySlug("de", hub.slugs.de)).toBe(hub);
		}
		const [first] = HUBS;
		if (!first) {
			throw new Error("no hubs");
		}
		expect(hubPath("en", first)).toBe("/en/browse/under-6-minutes");
		expect(hubPath("de", first)).toBe("/de/entdecken/unter-6-minuten");
		expect(hubBySlug("en", "unter-6-minuten")).toBeUndefined();
	});

	it("builds an ItemList with absolute, ordered addresses", () => {
		const node = itemListNode("https://fabaluna.com", [
			{ name: "A", href: "/en/stories/a" },
			{ name: "B", href: "/en/stories/b" },
		]);
		expect(node.numberOfItems).toBe(2);
		expect((node.itemListElement as Array<{ url: string; position: number }>)[1]).toMatchObject({
			position: 2,
			url: "https://fabaluna.com/en/stories/b",
		});
	});
});
