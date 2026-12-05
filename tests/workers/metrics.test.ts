/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema";
import {
	audioAssets,
	chapterI18n,
	chapters,
	languageRevenue,
	listenRollups,
	listenUserDays,
	stories,
	subscriptions,
	voiceSampleDays,
} from "../../src/db/schema";
import { DAY_MS } from "../../src/lib/analytics/constants";
import {
	chapterProgression,
	checkoutPerPaywallView,
	languagePayback,
	type MetricRead,
	payingShare,
	returnShare,
	samplePlays,
	taleCompletion,
} from "../../src/lib/analytics/metrics";
import { startOfUtcDay } from "../../src/lib/analytics/rollup";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (the content-queries recipe).
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

const NOW = Date.parse("2026-06-10T21:00:00Z");
const TODAY = "2026-06-10";
const WINDOW_START = "2026-06-08";
const OUTSIDE = "2026-06-01"; // before every window used below

/**
 * The metric read executor over the binding: prepare → all → raw rows. The
 * same plans run over REST in scripts/metrics.ts (the one-SQL-source rule).
 */
const read: MetricRead = async (plan) => {
	const result = await env.DB.prepare(plan.sql)
		.bind(...plan.params)
		.all();
	return result.results as Array<Record<string, unknown>>;
};

async function insertStory(id: string, type: "tale" | "book"): Promise<void> {
	const now = Date.now();
	await db.insert(stories).values({
		id,
		type,
		originLang: "en",
		sourceCollection: "test",
		pdSourceRef: "test",
		pdNotes: "metrics test row",
		ageMin: 3,
		ageMax: 7,
		freeChapters: 1,
		status: "draft",
		createdAt: now,
		updatedAt: now,
	});
}

async function insertChapterI18n(storyId: string, chapterId: string, ciId: string, number: number) {
	await db.insert(chapters).values({ id: chapterId, storyId, number });
	await db.insert(chapterI18n).values({
		id: ciId,
		chapterId,
		lang: "en",
		title: `${ciId} en`,
		textMd: "text",
		status: "published",
	});
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);

	// Content: a tale and a two-chapter book (en), plus a de book whose
	// audio cost exists but whose rollups are a different language.
	await insertStory("mx-tale", "tale");
	await insertChapterI18n("mx-tale", "mx-c1", "mx-ci-tale1", 1);
	// A de language version of the same chapter — the de rollup below points
	// at it (rollups key on (day, chapter_i18n_id)).
	await db.insert(chapterI18n).values({
		id: "mx-ci-tale1-de",
		chapterId: "mx-c1",
		lang: "de",
		title: "mx-ci-tale1 de",
		textMd: "text",
		status: "published",
	});
	await insertStory("mx-book", "book");
	await insertChapterI18n("mx-book", "mx-c2", "mx-ci-book1", 1);
	await insertChapterI18n("mx-book", "mx-c3", "mx-ci-book2", 2);

	// Rollups, deliberately mixed:
	// - tale: 4 starts / 3 completions in window; 1 start outside (excluded)
	// - book ch1: 10 starts, ch2: 6 starts (ratio 0.6) in window
	// - paywall funnel on the tale: 20 views, 4 checkout starts
	// - a de rollup that must not leak into en numbers
	await db.insert(listenRollups).values([
		{
			day: TODAY,
			chapterI18nId: "mx-ci-tale1",
			storyId: "mx-tale",
			chapterId: "mx-c1",
			lang: "en",
			starts: 3,
			completions: 2,
			seconds: 3000,
			paywallViews: 12,
			checkoutStarts: 3,
		},
		{
			day: WINDOW_START,
			chapterI18nId: "mx-ci-tale1",
			storyId: "mx-tale",
			chapterId: "mx-c1",
			lang: "en",
			starts: 1,
			completions: 1,
			seconds: 600,
			paywallViews: 8,
			checkoutStarts: 1,
		},
		{
			day: OUTSIDE,
			chapterI18nId: "mx-ci-tale1",
			storyId: "mx-tale",
			chapterId: "mx-c1",
			lang: "en",
			starts: 1,
			completions: 1,
			seconds: 600,
			paywallViews: 100,
			checkoutStarts: 100,
		},
		{
			day: TODAY,
			chapterI18nId: "mx-ci-book1",
			storyId: "mx-book",
			chapterId: "mx-c2",
			lang: "en",
			starts: 10,
			completions: 0,
			seconds: 5000,
			paywallViews: 0,
			checkoutStarts: 0,
		},
		{
			day: TODAY,
			chapterI18nId: "mx-ci-book2",
			storyId: "mx-book",
			chapterId: "mx-c3",
			lang: "en",
			starts: 6,
			completions: 0,
			seconds: 4000,
			paywallViews: 0,
			checkoutStarts: 0,
		},
		{
			day: TODAY,
			chapterI18nId: "mx-ci-tale1-de",
			storyId: "mx-tale",
			chapterId: "mx-c1",
			lang: "de",
			starts: 99,
			completions: 99,
			seconds: 99,
			paywallViews: 99,
			checkoutStarts: 99,
		},
	]);

	// Signed-in listening days: user-1 (returns next day, active subscriber),
	// user-2 (single day, canceled subscription), user-3 (de only, trialing),
	// user-4 (en first day long before the window — excluded from firsts).
	await db.insert(listenUserDays).values([
		{ day: TODAY, userId: "mx-user-1", lang: "en", starts: 1, seconds: 600 },
		{ day: WINDOW_START, userId: "mx-user-1", lang: "en", starts: 1, seconds: 600 },
		{ day: TODAY, userId: "mx-user-2", lang: "en", starts: 1, seconds: 300 },
		{ day: TODAY, userId: "mx-user-3", lang: "de", starts: 2, seconds: 900 },
		{ day: OUTSIDE, userId: "mx-user-4", lang: "en", starts: 1, seconds: 100 },
	]);

	const future = NOW + 30 * DAY_MS;
	await db.insert(subscriptions).values([
		{
			id: "mx-sub-1",
			userId: "mx-user-1",
			provider: "paddle",
			providerSubId: "mx-sub-1",
			status: "active",
			currentPeriodEnd: future,
			lastEventAt: NOW,
			updatedAt: NOW,
		},
		{
			id: "mx-sub-2",
			userId: "mx-user-2",
			provider: "paddle",
			providerSubId: "mx-sub-2",
			status: "canceled",
			currentPeriodEnd: future,
			lastEventAt: NOW,
			updatedAt: NOW,
		},
		{
			id: "mx-sub-3",
			userId: "mx-user-3",
			provider: "paddle",
			providerSubId: "mx-sub-3",
			status: "trialing",
			currentPeriodEnd: null,
			lastEventAt: NOW,
			updatedAt: NOW,
		},
	]);

	// The pipeline's cost ledger: en tale 100_000 µ$ + book chapters
	// 200_000 + 300_000; a de chapter 50_000. Superseded versions cost money
	// too — the ledger sums every generation.
	await db.insert(audioAssets).values([
		{
			id: "mx-aud-1",
			chapterI18nId: "mx-ci-tale1",
			version: 1,
			status: "ready",
			r2Key: "en/mx/mx-ci-tale1-v1.mp3",
			bytes: 1000,
			durationS: 60,
			contentType: "audio/mpeg",
			costMicrosUsd: 100_000,
		},
		{
			id: "mx-aud-2",
			chapterI18nId: "mx-ci-book1",
			version: 1,
			status: "ready",
			r2Key: "en/mx/mx-ci-book1-v1.mp3",
			bytes: 1000,
			durationS: 60,
			contentType: "audio/mpeg",
			costMicrosUsd: 200_000,
		},
		{
			id: "mx-aud-3",
			chapterI18nId: "mx-ci-book2",
			version: 1,
			status: "ready",
			r2Key: "en/mx/mx-ci-book2-v1.mp3",
			bytes: 1000,
			durationS: 60,
			contentType: "audio/mpeg",
			costMicrosUsd: 300_000,
		},
		{
			id: "mx-aud-4",
			chapterI18nId: "mx-ci-tale1",
			version: 2,
			status: "ready",
			r2Key: "en/mx/mx-ci-tale1-v2.mp3",
			bytes: 1000,
			durationS: 60,
			contentType: "audio/mpeg",
			costMicrosUsd: 40_000,
		},
		{
			id: "mx-aud-5",
			chapterI18nId: "mx-ci-tale1-de",
			version: 1,
			status: "ready",
			r2Key: "de/mx/mx-ci-tale1-de-v1.mp3",
			bytes: 1000,
			durationS: 60,
			contentType: "audio/mpeg",
			costMicrosUsd: 50_000,
		},
	]);

	await db.insert(languageRevenue).values([
		{ month: "2026-05", lang: "en", netMicros: 500_000, source: "owner", note: "" },
		{ month: "2026-06", lang: "en", netMicros: 490_000, source: "owner", note: "first real month" },
	]);
});

describe("gate metrics (against fixture rows)", () => {
	it("tale completion: tales only, in window, honest ratio", async () => {
		const result = await taleCompletion(read, "en", WINDOW_START);
		// 4 in-window tale starts, 3 completions; the outside-window day and
		// the de rollup are excluded.
		expect(result.starts).toBe(4);
		expect(result.completions).toBe(3);
		expect(result.share).toBeCloseTo(0.75);
	});

	it("tale completion returns null when nothing started (never NaN)", async () => {
		const result = await taleCompletion(read, "sv", WINDOW_START);
		expect(result.starts).toBe(0);
		expect(result.share).toBeNull();
	});

	it("chapter-2 progression: books only, starts ratio", async () => {
		const result = await chapterProgression(read, "en", WINDOW_START);
		expect(result.chapter1Starts).toBe(10);
		expect(result.chapter2Starts).toBe(6);
		expect(result.ratio).toBeCloseTo(0.6);
		// The tale's rows are not book chapters; the de rollup leaks nothing.
	});

	it("checkout per paywall view over the window", async () => {
		const result = await checkoutPerPaywallView(read, "en", WINDOW_START);
		expect(result.paywallViews).toBe(20);
		expect(result.checkoutStarts).toBe(4);
		expect(result.perView).toBeCloseTo(0.2);
		// Until C14/C15 emit events this is exactly what a fresh language shows:
		const zero = await checkoutPerPaywallView(read, "sv", WINDOW_START);
		expect(zero.perView).toBeNull();
	});

	it("paying share: signed-in listeners with a live subscription at period end", async () => {
		const result = await payingShare(read, "en", WINDOW_START, NOW);
		// en listeners in window: user-1 and user-2 (user-4's day is outside).
		expect(result.listeners).toBe(2);
		// user-1 active → paying; user-2 canceled → not.
		expect(result.paying).toBe(1);
		expect(result.share).toBeCloseTo(0.5);

		// A trialing subscription with no period end counts (de: user-3).
		const de = await payingShare(read, "de", WINDOW_START, NOW);
		expect(de.listeners).toBe(1);
		expect(de.paying).toBe(1);
		expect(de.share).toBe(1);
	});

	it("7-day return share within the window", async () => {
		const result = await returnShare(read, "en", WINDOW_START);
		// firsts in window: user-1 (returns next day) and user-2 (no return).
		expect(result.listeners).toBe(2);
		expect(result.returned).toBe(1);
		expect(result.share).toBeCloseTo(0.5);
	});
});

describe("voice sample plays (add-voice-sample task 3.3)", () => {
	it("leaves every gate metric identical and counts only the window", async () => {
		const gates = async () => ({
			tale: await taleCompletion(read, "en", WINDOW_START),
			chapters: await chapterProgression(read, "en", WINDOW_START),
			funnel: await checkoutPerPaywallView(read, "en", WINDOW_START),
			paying: await payingShare(read, "en", WINDOW_START, NOW),
			returning: await returnShare(read, "en", WINDOW_START),
		});
		const before = await gates();
		expect(await samplePlays(read, "en", WINDOW_START)).toEqual({ starts: 0, completions: 0 });

		await db.insert(voiceSampleDays).values([
			{ day: TODAY, sampleId: "mx-sample", lang: "en", starts: 40, completions: 25 },
			{ day: WINDOW_START, sampleId: "mx-sample", lang: "en", starts: 5, completions: 2 },
			{ day: OUTSIDE, sampleId: "mx-sample", lang: "en", starts: 1000, completions: 1000 },
			{ day: TODAY, sampleId: "mx-sample-de", lang: "de", starts: 77, completions: 77 },
		]);

		expect(await gates()).toEqual(before);
		expect(await samplePlays(read, "en", WINDOW_START)).toEqual({ starts: 45, completions: 27 });
		expect(await samplePlays(read, "de", WINDOW_START)).toEqual({ starts: 77, completions: 77 });
		expect(await samplePlays(read, "sv", WINDOW_START)).toEqual({ starts: 0, completions: 0 });
	});
});

describe("language payback (design decision 8)", () => {
	it("real ledger cost against recorded revenue", async () => {
		const result = await languagePayback(read, "en");
		// 100k + 200k + 300k + the superseded v2's 40k — every generation cost.
		expect(result.costMicros).toBe(640_000);
		expect(result.revenueMicros).toBe(990_000);
		expect(result.months).toBe(2);
		expect(result.netMicros).toBe(350_000);
	});

	it("no revenue recorded yet → null net, real cost still shown", async () => {
		const result = await languagePayback(read, "de");
		expect(result.costMicros).toBe(50_000);
		expect(result.months).toBe(0);
		expect(result.netMicros).toBeNull();
	});
});

describe("startDayFor (trailing windows)", () => {
	it("computes the inclusive UTC start day", async () => {
		const { startDayFor } = await import("../../src/lib/analytics/metrics");
		expect(startDayFor(1, NOW)).toBe(TODAY);
		expect(startDayFor(3, NOW)).toBe(WINDOW_START);
		expect(startDayFor(28, NOW)).toBe("2026-05-14");
		expect(startDayFor(30, startOfUtcDay(NOW))).toBe("2026-05-12");
	});
});
