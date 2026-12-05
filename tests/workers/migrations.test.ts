/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq, getTableName } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (readD1Migrations at config load → miniflare.bindings).
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;

// Every table of the migrations directory: 0000_quick_galactus.sql (the
// Stage 0 subset) plus the additive 0001_nervous_dragon_lord.sql
// (add-content-model, the plan's "migration 0002") and the additive
// 0004_worried_anita_blake.sql (add-listen-tracking — the analytics tables).
const allTables = [
	schema.user,
	schema.session,
	schema.account,
	schema.verification,
	schema.stories,
	schema.storyI18n,
	schema.chapters,
	schema.chapterI18n,
	schema.audioAssets,
	schema.subscriptions,
	schema.webhookEvents,
	schema.collections,
	schema.collectionI18n,
	schema.storyCollections,
	schema.voices,
	schema.storyCast,
	schema.storyRestrictions,
	schema.listenEvents,
	schema.listenRollups,
	schema.listenUserDays,
	schema.languageRevenue,
	// add-voice-sample: the sample registry and its daily play counter.
	schema.voiceSamples,
	schema.voiceSampleDays,
] as const;

// The drizzle instance does not connect at construction, so it is safe to
// build before the migrations are applied.
const db = drizzle(env.DB, { schema });

describe("D1 migrations on an empty database", () => {
	beforeAll(async () => {
		// Idempotent: only migrations not yet recorded in d1_migrations run, so
		// re-running this per test file is safe (matches the plugin's D1 recipe).
		await applyD1Migrations(env.DB, migrations);
	});

	it("applies every migration and leaves all 23 tables queryable and empty", async () => {
		expect(migrations.length).toBeGreaterThanOrEqual(1);

		for (const table of allTables) {
			await expect(
				db.$count(table),
				`table ${getTableName(table)} should exist and be queryable`,
			).resolves.toBe(0);
		}
	});

	it("round-trips a row through the stories table", async () => {
		// ULID-shaped id: 26 Crockford base32 characters, application-generated
		// per design decision 12; timestamps are integer Unix milliseconds.
		const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
		const now = Date.now();

		await db.insert(schema.stories).values({
			id,
			type: "tale",
			originLang: "en",
			sourceCollection: "gutenberg",
			pdSourceRef: "https://www.gutenberg.org/ebooks/16",
			pdNotes: "Self-contained migrations test row",
			ageMin: 4,
			ageMax: 8,
			freeChapters: 1,
			status: "draft",
			createdAt: now,
			updatedAt: now,
		});

		const [row] = await db.select().from(schema.stories).where(eq(schema.stories.id, id));
		expect(row).toEqual({
			id,
			type: "tale",
			originLang: "en",
			sourceCollection: "gutenberg",
			pdSourceRef: "https://www.gutenberg.org/ebooks/16",
			pdNotes: "Self-contained migrations test row",
			ageMin: 4,
			ageMax: 8,
			freeChapters: 1,
			// add-seo-base migration 0003: the nullable author, null when unset.
			originalAuthor: null,
			status: "draft",
			createdAt: now,
			updatedAt: now,
		});

		await db.delete(schema.stories).where(eq(schema.stories.id, id));
		await expect(db.$count(schema.stories), "stories should be empty again").resolves.toBe(0);
	});
});
