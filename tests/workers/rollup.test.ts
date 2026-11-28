/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema";
import {
	chapterI18n,
	chapters,
	listenEvents,
	listenRollups,
	listenUserDays,
	stories,
} from "../../src/db/schema";
import { DAY_MS } from "../../src/lib/analytics/constants";
import { buildRollupPlans, runNightlyRollup } from "../../src/lib/analytics/rollup";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (the content-queries recipe). Every test file gets
// isolated storage, so applying the migrations here is safe.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

// "Now" for the whole file: a fixed evening moment, so day bucketing and
// the recompute window are deterministic.
const NOW = Date.parse("2026-06-10T21:00:00Z");
const TODAY = "2026-06-10";
const YESTERDAY = "2026-06-09";

// Fixture ids (fixed; the pre-insert cleanup keeps reruns idempotent).
const STORY = {
	tale: "ru-tale",
	book: "ru-book",
};
const CHAPTER = {
	tale1: "ru-c-tale1",
	book1: "ru-c-book1",
	book2: "ru-c-book2",
};
const CI = {
	tale1: "ru-ci-tale1",
	book1: "ru-ci-book1",
	book2: "ru-ci-book2",
	// Never inserted as a chapter version: raw events pointing here must be
	// DROPPED by the rollup's join (design decision 1).
	unknown: "ru-ci-unknown",
};

async function insertStory(id: string, type: "tale" | "book"): Promise<void> {
	const now = Date.now();
	await db.insert(stories).values({
		id,
		type,
		originLang: "en",
		sourceCollection: "test",
		pdSourceRef: "test",
		pdNotes: "rollup test row",
		ageMin: 3,
		ageMax: 7,
		freeChapters: 1,
		status: "draft",
		createdAt: now,
		updatedAt: now,
	});
}

async function insertChapter(storyId: string, chapterId: string, number: number): Promise<void> {
	await db.insert(chapters).values({ id: chapterId, storyId, number });
	await db.insert(chapterI18n).values({
		id: `ru-ci-${chapterId.slice(5)}`,
		chapterId,
		lang: "en",
		title: `${chapterId} en`,
		textMd: "text",
		status: "published",
	});
}

function rawEvent(fields: {
	sessionId: string;
	chapterI18nId: string;
	type: string;
	seconds?: number;
	at: number;
	userId?: string | null;
}): typeof listenEvents.$inferInsert {
	return {
		id: `ru-ev-${fields.sessionId}-${fields.chapterI18nId}-${fields.type}-${fields.at}`,
		sessionId: fields.sessionId,
		userId: fields.userId ?? null,
		chapterI18nId: fields.chapterI18nId,
		type: fields.type,
		seconds: fields.seconds ?? 0,
		at: fields.at,
	};
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
	// Content fixture: a tale and a two-chapter book, one language version each.
	await insertStory(STORY.tale, "tale");
	await insertChapter(STORY.tale, CHAPTER.tale1, 1);
	await insertStory(STORY.book, "book");
	await insertChapter(STORY.book, CHAPTER.book1, 1);
	await insertChapter(STORY.book, CHAPTER.book2, 2);
});

describe("runNightlyRollup (the scheduled handler's executor)", () => {
	it("aggregates a day of events, dropping rows whose chapter id does not join", async () => {
		const s1 = "ru-sess-1";
		const s2 = "ru-sess-2";
		await db.insert(listenEvents).values([
			// A full anonymous play of the tale, today.
			rawEvent({ sessionId: s1, chapterI18nId: CI.tale1, type: "started", at: NOW - 600_000 }),
			rawEvent({
				sessionId: s1,
				chapterI18nId: CI.tale1,
				type: "pct25",
				seconds: 150,
				at: NOW - 450_000,
			}),
			rawEvent({
				sessionId: s1,
				chapterI18nId: CI.tale1,
				type: "completed",
				seconds: 450,
				at: NOW,
			}),
			// A signed-in start of the book's chapter 1, yesterday.
			rawEvent({
				sessionId: s2,
				userId: "ru-user-1",
				chapterI18nId: CI.book1,
				type: "started",
				at: NOW - DAY_MS,
			}),
			rawEvent({
				sessionId: s2,
				userId: "ru-user-1",
				chapterI18nId: CI.book1,
				type: "pct50",
				seconds: 300,
				at: NOW - DAY_MS + 60_000,
			}),
			// Spoofed: no such chapter_i18n row — must vanish at rollup.
			rawEvent({
				sessionId: s1,
				chapterI18nId: CI.unknown,
				type: "started",
				seconds: 5000,
				at: NOW - 1000,
			}),
		]);

		await runNightlyRollup(env.DB, NOW);

		const rollups = await db.select().from(listenRollups);
		const taleRow = rollups.find((row) => row.chapterI18nId === CI.tale1);
		expect(taleRow).toEqual({
			day: TODAY,
			chapterI18nId: CI.tale1,
			storyId: STORY.tale,
			chapterId: CHAPTER.tale1,
			lang: "en",
			starts: 1,
			completions: 1,
			seconds: 600, // 150 + 450
			paywallViews: 0,
			checkoutStarts: 0,
		});
		const book1Row = rollups.find((row) => row.chapterI18nId === CI.book1);
		expect(book1Row).toMatchObject({ day: YESTERDAY, starts: 1, seconds: 300 });
		// Join-validation: the unknown id produced NO row, whatever its fields.
		expect(rollups.find((row) => row.chapterI18nId === CI.unknown)).toBeUndefined();

		// User-days: signed-in rows only, per (day, user, lang).
		const userDays = await db.select().from(listenUserDays);
		expect(userDays).toEqual([
			{
				day: YESTERDAY,
				userId: "ru-user-1",
				lang: "en",
				starts: 1,
				seconds: 300,
			},
		]);
	});

	it("converges on re-run (idempotent — the upserts overwrite, nothing adds)", async () => {
		const before = (await db.select().from(listenRollups)).sort((a, b) =>
			a.chapterI18nId.localeCompare(b.chapterI18nId),
		);
		// A late pagehide beacon for an event already rolled up (the midnight
		// straggler the 3-day window exists for).
		await db.insert(listenEvents).values([
			rawEvent({
				sessionId: "ru-sess-1",
				chapterI18nId: CI.tale1,
				type: "pct50",
				seconds: 150,
				at: NOW - 300_000,
			}),
		]);
		await runNightlyRollup(env.DB, NOW);
		const after = (await db.select().from(listenRollups)).sort((a, b) =>
			a.chapterI18nId.localeCompare(b.chapterI18nId),
		);

		expect(after).toHaveLength(before.length);
		const taleRow = after.find((row) => row.chapterI18nId === CI.tale1);
		// Recomputed from scratch: the new pct50's seconds are included, and
		// nothing was double-counted from the previous run.
		expect(taleRow).toMatchObject({ day: TODAY, starts: 1, completions: 1, seconds: 750 });

		// And once more for good measure — the numbers stay.
		await runNightlyRollup(env.DB, NOW);
		const stable = (await db.select().from(listenRollups)).find(
			(row) => row.chapterI18nId === CI.tale1,
		);
		expect(stable).toMatchObject({ seconds: 750, starts: 1, completions: 1 });
	});

	it("deletes raw events past retention and keeps the aggregates", async () => {
		// An ancient event the window never sees (35+ days old).
		const ancientAt = NOW - 40 * DAY_MS;
		await db.insert(listenEvents).values([
			rawEvent({
				sessionId: "ru-sess-old",
				chapterI18nId: CI.tale1,
				type: "started",
				at: ancientAt,
			}),
		]);
		expect(
			(await db.select().from(listenEvents).where(eq(listenEvents.at, ancientAt))).length,
		).toBeGreaterThan(0);

		await runNightlyRollup(env.DB, NOW);

		expect(await db.select().from(listenEvents).where(eq(listenEvents.at, ancientAt))).toEqual([]);
		// The rollup rows behind the deleted raw events persist.
		expect((await db.select().from(listenRollups)).length).toBeGreaterThanOrEqual(2);
	});

	it("recomputes only the 3-day window (an old day's rollup is left alone)", async () => {
		// Roll up an old day (simulate: a run right after that day), then add
		// a raw event for that old day and run "now" — the old rollup must
		// NOT change (the window starts at NOW - 2 days), and the event must
		// not be deleted (retention is 35 days).
		const oldDay = NOW - 10 * DAY_MS;
		await db.insert(listenEvents).values([
			rawEvent({
				sessionId: "ru-sess-9",
				chapterI18nId: CI.book2,
				type: "started",
				at: oldDay,
			}),
		]);
		await runNightlyRollup(env.DB, oldDay);
		const rolledOldDay = (await db.select().from(listenRollups)).find(
			(row) => row.chapterI18nId === CI.book2,
		);
		expect(rolledOldDay).toMatchObject({ starts: 1, seconds: 0 });

		await runNightlyRollup(env.DB, NOW); // today's run: old day outside window
		const stillOld = (await db.select().from(listenRollups)).find(
			(row) => row.chapterI18nId === CI.book2,
		);
		expect(stillOld).toMatchObject({ starts: 1, seconds: 0 });
	});

	it("buildRollupPlans' statements are exactly what the executor runs", async () => {
		// The REST executor (scripts/metrics.ts) runs the same plans
		// sequentially — pin that the shared source produces a valid batch
		// against this database (statement text is pinned in the unit tests).
		const plans = buildRollupPlans(NOW);
		for (const plan of plans.statements) {
			await env.DB.prepare(plan.sql)
				.bind(...plan.params)
				.run();
		}
		// Convergence: the rollups are unchanged by the identical re-run.
		const taleRow = (await db.select().from(listenRollups)).find(
			(row) => row.chapterI18nId === CI.tale1,
		);
		expect(taleRow).toMatchObject({ starts: 1, completions: 1, seconds: 750 });
	});
});
