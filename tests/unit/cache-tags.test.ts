import { describe, expect, it } from "vitest";
import { catalogTags, collectionTags, storyTags } from "../../src/lib/cache-tags";

/**
 * Tag assembly is the revalidation contract: scripts/seed.ts, the pipeline's
 * future publish step and the e2e revalidation spec all purge by these exact
 * strings (`POST /api/admin/revalidate` → `revalidateTag(tag, "max")`), so a
 * rename here silently breaks cache purges — pinned as strings.
 */
describe("cache tag assembly (task 2.2)", () => {
	it("tags a story page with story:<id> and lang:<lang>", () => {
		expect(storyTags("01ABC", "en")).toEqual(["story:01ABC", "lang:en"]);
	});

	it("tags listings with catalog:<lang> and lang:<lang>", () => {
		expect(catalogTags("en")).toEqual(["catalog:en", "lang:en"]);
	});

	it("tags a collection hub with the catalog tags plus every member's story tag", () => {
		expect(collectionTags("en", ["01ABC", "01DEF"])).toEqual([
			"catalog:en",
			"lang:en",
			"story:01ABC",
			"story:01DEF",
		]);
	});

	it("keeps the hub tags well-formed for an empty collection", () => {
		expect(collectionTags("en", [])).toEqual(["catalog:en", "lang:en"]);
	});
});
