/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import { listSimilarStories } from "../../src/db/queries/content";
import * as schema from "../../src/db/schema";

const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });
const NOW = Date.parse("2026-06-01T00:00:00Z");
const TS = Date.parse("2026-01-01T00:00:00Z");

// target: Grimm tale for 3-7, 5 minutes, in collection "sim-col".
// ranked: same collection > same author > same source > age overlap > nearest length.
const S = {
	target: "sim-target",
	inCollection: "sim-in-collection",
	sameAuthor: "sim-same-author",
	sameSource: "sim-same-source",
	ageOnly: "sim-age-only",
	farAge: "sim-far-age",
	draft: "sim-draft",
};
const ids = Object.values(S);
const MINUTES: Record<string, number> = {
	[S.target]: 5,
	[S.inCollection]: 20,
	[S.sameAuthor]: 9,
	[S.sameSource]: 6,
	[S.ageOnly]: 5,
	[S.farAge]: 5,
	[S.draft]: 5,
};

function story(
	id: string,
	over: Partial<typeof schema.stories.$inferInsert> = {},
): typeof schema.stories.$inferInsert {
	return {
		id,
		type: "tale",
		originLang: "en",
		sourceCollection: "other-anthology",
		pdSourceRef: "x",
		pdNotes: "x",
		ageMin: 3,
		ageMax: 7,
		status: "published",
		createdAt: TS,
		updatedAt: TS,
		...over,
	};
}

describe("listSimilarStories", () => {
	beforeAll(async () => {
		await applyD1Migrations(env.DB, migrations);
		await db.batch([
			db.delete(schema.chapterI18n).where(
				inArray(
					schema.chapterI18n.chapterId,
					ids.map((id) => `${id}-c`),
				),
			),
			db.delete(schema.chapters).where(inArray(schema.chapters.storyId, ids)),
			db.delete(schema.storyCollections).where(inArray(schema.storyCollections.storyId, ids)),
			db.delete(schema.storyI18n).where(inArray(schema.storyI18n.storyId, ids)),
			db.delete(schema.stories).where(inArray(schema.stories.id, ids)),
			db
				.delete(schema.collectionI18n)
				.where(inArray(schema.collectionI18n.collectionId, ["sim-col"])),
			db.delete(schema.collections).where(inArray(schema.collections.id, ["sim-col"])),
		]);
		await db.batch([
			db
				.insert(schema.stories)
				.values([
					story(S.target, { originalAuthor: "Grimm", sourceCollection: "grimm-kinder" }),
					story(S.inCollection, { ageMin: 9, ageMax: 12 }),
					story(S.sameAuthor, { originalAuthor: "Grimm", ageMin: 9, ageMax: 12 }),
					story(S.sameSource, { sourceCollection: "grimm-kinder", ageMin: 9, ageMax: 12 }),
					story(S.ageOnly),
					story(S.farAge, { ageMin: 10, ageMax: 12 }),
					story(S.draft, { originalAuthor: "Grimm", sourceCollection: "grimm-kinder" }),
				]),
			db.insert(schema.storyI18n).values(
				ids.map((id) => ({
					storyId: id,
					lang: "en",
					slug: id,
					title: id,
					summary: `${id} summary`,
					aboutMd: "about",
					status: id === S.draft ? "draft" : "published",
				})),
			),
			db
				.insert(schema.chapters)
				.values(ids.map((id) => ({ id: `${id}-c`, storyId: id, number: 1 }))),
			db.insert(schema.chapterI18n).values(
				ids.map((id) => ({
					id: `${id}-ci`,
					chapterId: `${id}-c`,
					lang: "en",
					title: "c",
					textMd: "t",
					estMinutes: MINUTES[id],
					status: "published",
				})),
			),
			db.insert(schema.collections).values({ id: "sim-col", createdAt: TS }),
			db.insert(schema.storyCollections).values([
				{ storyId: S.target, collectionId: "sim-col" },
				{ storyId: S.inCollection, collectionId: "sim-col" },
			]),
		]);
	});

	const target = {
		id: S.target,
		ageMin: 3,
		ageMax: 7,
		originalAuthor: "Grimm",
		sourceCollection: "grimm-kinder",
	};

	it("ranks a shared collection, then author, then source, then age, never itself or a draft", async () => {
		const result = await listSimilarStories(db, target, "en", 10, NOW);
		expect(result.map((entry) => entry.story.id)).toEqual([
			S.inCollection,
			S.sameAuthor,
			S.sameSource,
			S.ageOnly,
			S.farAge,
		]);
	});

	it("caps the result", async () => {
		expect(await listSimilarStories(db, target, "en", 2, NOW)).toHaveLength(2);
	});

	it("still offers stories without any collection, author or age match", async () => {
		const loner = {
			...target,
			id: "sim-nobody",
			originalAuthor: null,
			sourceCollection: "x",
			ageMin: 1,
			ageMax: 1,
		};
		expect((await listSimilarStories(db, loner, "en", 3, NOW)).length).toBe(3);
	});
});
