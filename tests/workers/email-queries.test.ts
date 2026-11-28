/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import {
	buildWeeklyPlans,
	DIGEST_CAP,
	digestWindowStart,
	getWeeklyOptIn,
	listNewStories,
	listOptedInUsers,
	type OptedInRecipient,
	type RawDigestRow,
	type RawOptedInRow,
	type SqlPlan,
	stampEmailed,
} from "../../src/db/queries/email";
import * as schema from "../../src/db/schema";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (the content-queries recipe). Every test file gets
// isolated storage, so applying the migrations here is safe.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

// A Wednesday run; fixtures sit around the window boundaries. The window
// is open at the start (`>`), closed at the end (`<=`).
const UNTIL = Date.parse("2026-06-10T15:00:00Z");
const IN_WINDOW_1 = UNTIL - 60_000; // newest — reviewed
const IN_WINDOW_2 = UNTIL - 300_000; // unreviewed → COALESCE to story createdAt
const IN_WINDOW_3 = UNTIL - 600_000; // oldest in the cap window, exactly at the boundary test's start
const IN_WINDOW_4 = UNTIL - 700_000; // 4th in-window story — proves the cap
const WINDOW_START = IN_WINDOW_4; // the cap test's window: (IN_WINDOW_4, UNTIL] holds 4 stories
const _BEFORE_WINDOW = Date.parse("2026-05-01T00:00:00Z");
const FUTURE = Date.parse("2030-01-01T00:00:00Z");

// ---------------------------------------------------------------------------
// Fixture ids (fixed; pre-insert cleanup keeps reruns idempotent)
// ---------------------------------------------------------------------------

const S = {
	taleNew: "eq-tale-new",
	taleOld: "eq-tale-old",
	bookNew: "eq-book-new",
	extra: "eq-extra-tale",
	draft: "eq-draft",
	beta: "eq-beta",
	restricted: "eq-restricted",
};
const CI = {
	taleNew: "eq-ci-tale-new",
	taleOld: "eq-ci-tale-old",
	bookNew: "eq-ci-book-new",
	extra: "eq-ci-extra",
	draft: "eq-ci-draft",
	beta: "eq-ci-beta",
	restricted: "eq-ci-restricted",
};
const U = {
	optIn: "eq-user-optin",
	optInNoEmail: "eq-user-optin-never-emailed",
	optedOut: "eq-user-optedout",
	ghost: "eq-user-ghost-preference",
};
const ALL_STORY_IDS = Object.values(S);

/** One published story + its en version; window fields optional. */
function storyFixture(
	storyId: string,
	ciId: string,
	type: "tale" | "book",
	opts: {
		createdAt?: number;
		reviewedAt?: number;
		storyStatus?: "published" | "draft";
		i18nStatus?: "published" | "draft" | "beta";
		lang?: string;
	} = {},
) {
	const createdAt = opts.createdAt ?? IN_WINDOW_2;
	return {
		story: {
			id: storyId,
			type,
			originLang: "en",
			sourceCollection: "gutenberg",
			pdSourceRef: "x",
			pdNotes: "x",
			ageMin: 3,
			ageMax: 7,
			status: opts.storyStatus ?? "published",
			createdAt,
			updatedAt: createdAt,
		},
		i18n: {
			storyId,
			lang: opts.lang ?? "en",
			slug: ciId,
			title: ciId,
			summary: `${ciId} summary`,
			aboutMd: "about",
			status: opts.i18nStatus ?? "published",
			reviewedAt: opts.reviewedAt ?? null,
		},
	};
}

describe("email query layer (task 1.3)", () => {
	beforeAll(async () => {
		await applyD1Migrations(env.DB, migrations);

		await db.batch([
			db.delete(schema.storyI18n).where(inArray(schema.storyI18n.storyId, ALL_STORY_IDS)),
			db.delete(schema.stories).where(inArray(schema.stories.id, ALL_STORY_IDS)),
			db.delete(schema.storyRestrictions).where(eq(schema.storyRestrictions.storyId, S.restricted)),
			db
				.delete(schema.emailPreferences)
				.where(inArray(schema.emailPreferences.userId, Object.values(U))),
			db.delete(schema.user).where(inArray(schema.user.id, Object.values(U))),
		]);

		// Window content: newest tale reviewed in-window, a book whose version
		// was never reviewed (COALESCE falls back to the story's createdAt),
		// and a story whose reviewedAt sits exactly at the exclusive start.
		const fixtures = [
			storyFixture(S.taleNew, CI.taleNew, "tale", { reviewedAt: IN_WINDOW_1 }),
			storyFixture(S.bookNew, CI.bookNew, "book", { createdAt: IN_WINDOW_2 }),
			storyFixture(S.taleOld, CI.taleOld, "tale", { reviewedAt: IN_WINDOW_3 }),
			storyFixture(S.extra, CI.extra, "tale", { createdAt: IN_WINDOW_4 }),
			// Not selectable: draft story status, draft + beta versions, a
			// version restricted in en (visible in de), a story published after
			// the run (future reviewedAt).
			storyFixture(S.draft, CI.draft, "tale", { storyStatus: "draft" }),
			storyFixture(S.beta, CI.beta, "tale", { i18nStatus: "beta" }),
			storyFixture(S.restricted, CI.restricted, "tale", { reviewedAt: IN_WINDOW_1 }),
			storyFixture("eq-future", "eq-ci-future", "tale", { reviewedAt: FUTURE }),
		];
		await db.insert(schema.stories).values(fixtures.map((f) => f.story));
		await db.insert(schema.storyI18n).values(fixtures.map((f) => f.i18n));
		// The restricted story also carries a de version: same window, no
		// restriction in de — the restriction rule is per language.
		await db.insert(schema.storyI18n).values({
			storyId: S.restricted,
			lang: "de",
			slug: "eq-ci-restricted-de",
			title: CI.restricted,
			summary: "de",
			aboutMd: "about",
			status: "published",
			reviewedAt: IN_WINDOW_1,
		});
		await db.insert(schema.storyRestrictions).values({
			storyId: S.restricted,
			lang: "en",
			restrictedUntil: FUTURE,
		});

		// Recipients: opted-in (with + without a last-emailed stamp), opted
		// out, and a preference whose user row is gone (the join drops it).
		await db.insert(schema.user).values([
			{ id: U.optIn, email: "eq-optin@example.com", name: "x" },
			{ id: U.optInNoEmail, email: "eq-never@example.com", name: "x" },
			{ id: U.optedOut, email: "eq-out@example.com", name: "x" },
		]);
		await db.insert(schema.emailPreferences).values([
			{ userId: U.optIn, weeklyOptIn: true, updatedAt: 111, lastEmailedAt: WINDOW_START },
			{ userId: U.optInNoEmail, weeklyOptIn: true, updatedAt: 222, lastEmailedAt: null },
			{ userId: U.optedOut, weeklyOptIn: false, updatedAt: 333, lastEmailedAt: 444 },
			{ userId: U.ghost, weeklyOptIn: true, updatedAt: 555, lastEmailedAt: null },
		]);
	});

	it("lists only opted-in users with their address, dropping ghost preferences", async () => {
		const users = await listOptedInUsers(db);
		const ids = users.map((u) => u.userId).sort();
		expect(ids).toEqual([U.optIn, U.optInNoEmail]);
		const stamped = users.find((u) => u.userId === U.optIn);
		expect(stamped?.email).toBe("eq-optin@example.com");
		expect(stamped?.lastEmailedAt).toBe(WINDOW_START);
		expect(stamped?.optedInAt).toBe(111);
	});

	it("derives the window start: last email, else opt-in moment", () => {
		const withStamp: OptedInRecipient = {
			userId: "u",
			email: "e",
			lastEmailedAt: 100,
			optedInAt: 50,
		};
		expect(digestWindowStart(withStamp)).toBe(100);
		expect(digestWindowStart({ ...withStamp, lastEmailedAt: null })).toBe(50);
	});

	it("selects tales AND books published in the window, newest first, capped at three", async () => {
		const stories = await listNewStories(db, "en", WINDOW_START, UNTIL);
		// cap: 4 published stories are in the window; exactly 3 come back.
		expect(DIGEST_CAP).toBe(3);
		expect(stories.map((s) => s.storyId)).toEqual([S.taleNew, S.bookNew, S.taleOld]);
		expect(stories.map((s) => s.type)).toEqual(["tale", "book", "tale"]);
		expect(stories[0].publishedAt).toBe(IN_WINDOW_1);
		// The unreviewed book's date falls back to the story's creation.
		expect(stories[1].publishedAt).toBe(IN_WINDOW_2);
	});

	it("excludes draft/beta versions and stories not visible in the market", async () => {
		// Window starting exactly at taleOld's reviewedAt: it is excluded by
		// the open start — everything else visible is in.
		const stories = await listNewStories(db, "en", IN_WINDOW_3, UNTIL);
		const ids = stories.map((s) => s.storyId);
		expect(ids).not.toContain(S.draft); // draft STORY status
		expect(ids).not.toContain(S.beta); // beta VERSION status
		expect(ids).not.toContain(S.restricted); // restricted in en …
		expect(ids).not.toContain(S.taleOld); // … open window start

		// The same story is visible in a language without the restriction.
		const de = await listNewStories(db, "de", IN_WINDOW_3, UNTIL);
		expect(de.map((s) => s.storyId)).toContain(S.restricted);
	});

	it("respects the window boundaries: exclusive start, inclusive end", async () => {
		// reviewedAt exactly at the start is EXCLUDED (the window is open).
		const at = await listNewStories(db, "en", IN_WINDOW_3, UNTIL);
		expect(at.map((s) => s.storyId)).not.toContain(S.taleOld);
		// reviewedAt exactly at the end is INCLUDED.
		const untilExact = await listNewStories(db, "en", WINDOW_START, IN_WINDOW_1);
		expect(untilExact.map((s) => s.storyId)).toContain(S.taleNew);
	});

	it("stamps last_emailed_at, and only that", async () => {
		await stampEmailed(db, U.optIn, UNTIL);
		const row = await db
			.select()
			.from(schema.emailPreferences)
			.where(eq(schema.emailPreferences.userId, U.optIn));
		expect(row[0]?.lastEmailedAt).toBe(UNTIL);
		expect(row[0]?.weeklyOptIn).toBe(true);
		expect(row[0]?.updatedAt).toBe(111);
	});

	it("reads the opt-in state; absent rows are off", async () => {
		expect(await getWeeklyOptIn(db, U.optIn)).toBe(true);
		expect(await getWeeklyOptIn(db, U.optedOut)).toBe(false);
		expect(await getWeeklyOptIn(db, "eq-nobody")).toBe(false);
	});

	it("builds REST plans structurally equal to the executed statements", async () => {
		const plans = buildWeeklyPlans("en", WINDOW_START, UNTIL);
		// The plans run over REST and return the same rows the binding path
		// returned above — the single-source guarantee, executed for real.
		// Raw row shapes: the SQL's explicit aliases.
		const optedInRows = await env.DB.prepare(plans.optedIn.sql).all<RawOptedInRow>();
		expect(optedInRows.results.map((r) => r.user_id).sort()).toEqual([U.optIn, U.optInNoEmail]);

		// `.bind(...)` (not the variadic shortcut) — Miniflare's D1 emulation
		// miscounts variadic `all(...params)` bindings.
		const storyRows = await env.DB.prepare(plans.newStories.sql)
			.bind(...plans.newStories.params)
			.all<RawDigestRow>();
		expect(storyRows.results.map((r) => r.story_id)).toEqual([S.taleNew, S.bookNew, S.taleOld]);
	});

	it("uses no boolean parameters (the D1 REST params reject JSON booleans)", () => {
		const plans: Record<string, SqlPlan> = buildWeeklyPlans("en", WINDOW_START, UNTIL);
		for (const plan of Object.values(plans)) {
			for (const param of plan.params) {
				expect(typeof param === "boolean").toBe(false);
			}
		}
	});
});
