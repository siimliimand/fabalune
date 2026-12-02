/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../../src/db/schema";

// The page wrappers over the real query layer. unstable_cache needs a Next
// runtime, so it is replaced by a recorder that runs the callback directly
// and keeps the tags it was created with; getDbAsync is pointed at the
// test D1.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

const created: Array<{ keyParts: string[]; tags: string[] }> = [];
vi.mock("next/cache", () => ({
	unstable_cache: (fn: () => Promise<unknown>, keyParts: string[], options: { tags: string[] }) => {
		created.push({ keyParts, tags: options.tags });
		return fn;
	},
}));
vi.mock("@/db/client", () => ({ getDbAsync: async () => db }));

const { getCatalogPage, getCollectionPage, getHomePage, getStoryPage } = await import(
	"../../src/lib/stories"
);

const TS = Date.parse("2026-01-01T00:00:00Z");
const PUB = "sc-published";
const DRAFT = "sc-draft";
const COL = "sc-col";

function story(id: string, status: string): typeof schema.stories.$inferInsert {
	return {
		id,
		type: "tale",
		originLang: "en",
		sourceCollection: "x",
		pdSourceRef: "x",
		pdNotes: "x",
		ageMin: 3,
		ageMax: 7,
		status,
		createdAt: TS,
		updatedAt: TS,
	};
}

describe("stories.ts cache wrappers", () => {
	beforeAll(async () => {
		await applyD1Migrations(env.DB, migrations);
		await db.batch([
			db.insert(schema.stories).values([story(PUB, "published"), story(DRAFT, "draft")]),
			db.insert(schema.storyI18n).values(
				[PUB, DRAFT].map((id) => ({
					storyId: id,
					lang: "en",
					slug: `${id}-slug`,
					title: id,
					summary: "s",
					aboutMd: "about",
					status: id === PUB ? "published" : "draft",
				})),
			),
			db
				.insert(schema.chapters)
				.values([PUB, DRAFT].map((id) => ({ id: `${id}-c`, storyId: id, number: 1 }))),
			db.insert(schema.chapterI18n).values(
				[PUB, DRAFT].map((id) => ({
					id: `${id}-ci`,
					chapterId: `${id}-c`,
					lang: "en",
					title: "c",
					textMd: "t",
					estMinutes: 5,
					status: "published",
				})),
			),
			db.insert(schema.collections).values({ id: COL, createdAt: TS }),
			db
				.insert(schema.collectionI18n)
				.values({ collectionId: COL, lang: "en", slug: "sc-col-slug", name: "Col" }),
			db.insert(schema.storyCollections).values({ storyId: PUB, collectionId: COL }),
		]);
	});

	beforeEach(() => {
		created.length = 0;
	});

	it("getStoryPage returns the page shape, tagged story:<id> + lang:<lang>", async () => {
		const page = await getStoryPage("en", `${PUB}-slug`);
		expect(page).not.toBeNull();
		expect(page?.story.id).toBe(PUB);
		expect(page?.i18n.slug).toBe(`${PUB}-slug`);
		expect(page?.chapters).toHaveLength(1);
		expect(Array.isArray(page?.siblings)).toBe(true);
		expect(page?.collections.map((c) => c.id)).toEqual([COL]);
		expect(Array.isArray(page?.related)).toBe(true);
		expect(created).toEqual([
			{ keyParts: ["story-page", "en", `${PUB}-slug`], tags: [`story:${PUB}`, "lang:en"] },
		]);
	});

	it("getStoryPage is null for an unknown slug, an unknown language and a draft (no cache entry created)", async () => {
		expect(await getStoryPage("en", "no-such-slug")).toBeNull();
		expect(await getStoryPage("de", `${PUB}-slug`)).toBeNull();
		expect(await getStoryPage("en", `${DRAFT}-slug`)).toBeNull();
		expect(created).toEqual([]);
	});

	it("getCatalogPage lists published stories only, tagged catalog:<lang> + lang:<lang>", async () => {
		const page = await getCatalogPage("en");
		expect(page.entries.map((e) => e.story.id)).toContain(PUB);
		expect(page.entries.map((e) => e.story.id)).not.toContain(DRAFT);
		expect(page.collections.map((c) => c.collection.id)).toContain(COL);
		expect(created[0].tags).toEqual(["catalog:en", "lang:en"]);
		expect((await getCatalogPage("de")).entries).toEqual([]);
	});

	it("getHomePage picks tonight's story from the published catalog", async () => {
		const page = await getHomePage("en");
		expect(page.tonightsStory?.story.id).toBe(PUB);
		expect(page.highlights).toEqual([]);
		expect(created[0].tags).toEqual(["catalog:en", "lang:en"]);
		const empty = await getHomePage("de");
		expect(empty.tonightsStory).toBeNull();
		expect(empty.tonightsPlayback).toBeNull();
	});

	it("getCollectionPage returns the hub with the member tags, null for an unknown slug", async () => {
		const page = await getCollectionPage("en", "sc-col-slug");
		expect(page?.collection.id).toBe(COL);
		expect(page?.stories.map((e) => e.story.id)).toEqual([PUB]);
		expect(created[0].tags).toEqual(["catalog:en", "lang:en", `story:${PUB}`]);
		expect(await getCollectionPage("en", "nope")).toBeNull();
	});
});
