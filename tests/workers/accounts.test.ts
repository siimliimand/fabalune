/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq, like } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema";
import { deleteAccountData, handleDeleteAccount } from "../../src/lib/accounts/delete-account";
import { handleFavoritesList, handleFavoriteToggle } from "../../src/lib/accounts/favorites";
import { handleProgressLoad, handleProgressSave } from "../../src/lib/accounts/progress";
import { purgeExpiredVerifications } from "../../src/lib/auth/purge-verification";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (the content-queries recipe). Every test file gets
// isolated storage, so applying the migrations here is safe.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

// ---------------------------------------------------------------------------
// Fixtures (fixed ids; the pre-insert cleanup keeps reruns idempotent)
// ---------------------------------------------------------------------------

const USER = { id: "accounts-test-user", email: "accounts-test@example.com" };
const OTHER = { id: "accounts-test-other", email: "other@example.com" };
const STORY_A = "accounts-test-story-a";
const STORY_B = "accounts-test-story-b";
const CI_1 = "accounts-test-ci-1";
const CI_2 = "accounts-test-ci-2";
const STORY_DRAFT = "accounts-test-story-draft";
const CI_DRAFT = "accounts-test-ci-draft";
const CI_DRAFT_STORY = "accounts-test-ci-draft-story";

function depsFor(getSession: () => Promise<string | null>) {
	// A fresh sign-in by default; the stale-session tests override it.
	return { db, getSession, getSessionCreatedAt: async () => Date.now() as number | null };
}

const anonymous = () => depsFor(async () => null);
const asUser = () => depsFor(async () => USER.id);

function post(url: string, body: unknown): Request {
	return new Request(`https://fabaluna.com${url}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
}

/** Delete every fixture row, child tables first (no FKs; order for clarity). */
async function cleanup(): Promise<void> {
	await db.delete(schema.favorites).where(like(schema.favorites.userId, "accounts-%"));
	await db.delete(schema.progress).where(like(schema.progress.userId, "accounts-%"));
	await db
		.delete(schema.emailPreferences)
		.where(like(schema.emailPreferences.userId, "accounts-%"));
	await db.delete(schema.listenUserDays).where(like(schema.listenUserDays.userId, "accounts-%"));
	await db
		.delete(schema.listenEvents)
		.where(eq(schema.listenEvents.sessionId, "accounts-test-session"));
	await db.delete(schema.subscriptions).where(like(schema.subscriptions.id, "accounts-%"));
	await db.delete(schema.verification).where(like(schema.verification.id, "accounts-%"));
	await db.delete(schema.session).where(like(schema.session.userId, "accounts-%"));
	await db.delete(schema.account).where(like(schema.account.userId, "accounts-%"));
	await db.delete(schema.user).where(like(schema.user.email, "accounts-%@example.com"));
}

/**
 * Catalog fixtures the endpoints validate ids against: STORY_A/B published,
 * STORY_DRAFT draft; CI_1/CI_2 published chapters of published stories,
 * CI_DRAFT a draft chapter version, CI_DRAFT_STORY a published chapter
 * version of the draft story.
 */
async function seedCatalog(): Promise<void> {
	const now = Date.now();
	const story = (id: string, status: string) => ({
		id,
		type: "tale",
		originLang: "en",
		sourceCollection: "accounts-test",
		pdSourceRef: "x",
		pdNotes: "x",
		ageMin: 4,
		ageMax: 8,
		status,
		createdAt: now,
		updatedAt: now,
	});
	await db.delete(schema.stories).where(like(schema.stories.id, "accounts-test-%"));
	await db.delete(schema.storyI18n).where(like(schema.storyI18n.storyId, "accounts-test-%"));
	await db.delete(schema.chapters).where(like(schema.chapters.id, "accounts-test-%"));
	await db.delete(schema.chapterI18n).where(like(schema.chapterI18n.id, "accounts-test-%"));
	await db
		.insert(schema.stories)
		.values([
			story(STORY_A, "published"),
			story(STORY_B, "published"),
			story(STORY_DRAFT, "draft"),
		]);
	await db.insert(schema.storyI18n).values(
		[STORY_A, STORY_B, STORY_DRAFT].map((storyId) => ({
			storyId,
			lang: "en",
			slug: storyId,
			title: storyId,
			summary: "s",
			aboutMd: "a",
			status: storyId === STORY_DRAFT ? "draft" : "published",
		})),
	);
	await db.insert(schema.chapters).values([
		{ id: "accounts-test-chapter-1", storyId: STORY_A, number: 1 },
		{ id: "accounts-test-chapter-2", storyId: STORY_A, number: 2 },
		{ id: "accounts-test-chapter-3", storyId: STORY_A, number: 3 },
		{ id: "accounts-test-chapter-4", storyId: STORY_DRAFT, number: 1 },
	]);
	const version = (id: string, chapterId: string, status: string) => ({
		id,
		chapterId,
		lang: "en",
		title: id,
		textMd: "t",
		status,
	});
	await db
		.insert(schema.chapterI18n)
		.values([
			version(CI_1, "accounts-test-chapter-1", "published"),
			version(CI_2, "accounts-test-chapter-2", "published"),
			version(CI_DRAFT, "accounts-test-chapter-3", "draft"),
			version(CI_DRAFT_STORY, "accounts-test-chapter-4", "published"),
		]);
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
	await cleanup();
	await seedCatalog();
});

// ---------------------------------------------------------------------------
// Task 2.1 — favorites
// ---------------------------------------------------------------------------

describe("favorites (POST/GET /api/favorites)", () => {
	it("answers 401 for anonymous toggles and lists", async () => {
		expect(
			(
				await handleFavoriteToggle(
					post("/api/favorites", { storyId: STORY_A, favorite: true }),
					anonymous(),
				)
			).status,
		).toBe(401);
		expect((await handleFavoritesList(anonymous())).status).toBe(401);
	});

	it("toggles on, idempotently, and lists the ids newest-first", async () => {
		expect(
			(
				await handleFavoriteToggle(
					post("/api/favorites", { storyId: STORY_A, favorite: true }),
					asUser(),
				)
			).status,
		).toBe(204);
		// A repeated toggle is a no-op (the pair is the PK): still one row.
		expect(
			(
				await handleFavoriteToggle(
					post("/api/favorites", { storyId: STORY_A, favorite: true }),
					asUser(),
				)
			).status,
		).toBe(204);

		expect(
			(
				await handleFavoriteToggle(
					post("/api/favorites", { storyId: STORY_B, favorite: true }),
					asUser(),
				)
			).status,
		).toBe(204);

		const response = await handleFavoritesList(asUser());
		expect(response.status).toBe(200);
		const body = (await response.json()) as { storyIds: string[] };
		expect(body.storyIds).toEqual([STORY_B, STORY_A]);
		expect(response.headers.get("cache-control")).toBe("no-store");

		// Another user's list is unaffected (rows key by user).
		const other = await handleFavoritesList(depsFor(async () => OTHER.id));
		expect(((await other.json()) as { storyIds: string[] }).storyIds).toEqual([]);
	});

	it("toggles off (delete is a no-op when absent) and stays 204", async () => {
		expect(
			(
				await handleFavoriteToggle(
					post("/api/favorites", { storyId: STORY_A, favorite: false }),
					asUser(),
				)
			).status,
		).toBe(204);
		expect(
			(
				await handleFavoriteToggle(
					post("/api/favorites", { storyId: "never-was", favorite: false }),
					asUser(),
				)
			).status,
		).toBe(204);
		const rows = await db
			.select()
			.from(schema.favorites)
			.where(eq(schema.favorites.userId, USER.id));
		expect(rows.map((row) => row.storyId)).toEqual([STORY_B]);
	});

	it("answers 404 for an unknown or draft story and inserts nothing", async () => {
		const before = (await db.select().from(schema.favorites)).length;
		for (const storyId of ["no-such-story", STORY_DRAFT]) {
			const response = await handleFavoriteToggle(
				post("/api/favorites", { storyId, favorite: true }),
				asUser(),
			);
			expect(response.status, storyId).toBe(404);
		}
		expect((await db.select().from(schema.favorites)).length).toBe(before);
	});

	it("answers 429 with Retry-After when the per-user limiter refuses, keyed by user id", async () => {
		const keys: string[] = [];
		const limiter = {
			limit: async ({ key }: { key: string }) => {
				keys.push(key);
				return { success: false };
			},
		};
		const deps = { ...asUser(), limiter };
		const toggle = await handleFavoriteToggle(
			post("/api/favorites", { storyId: STORY_A, favorite: true }),
			deps,
		);
		expect(toggle.status).toBe(429);
		expect(toggle.headers.get("retry-after")).toBe("60");
		expect((await handleFavoritesList(deps)).status).toBe(429);
		expect(keys).toEqual([USER.id, USER.id]);
		// Anonymous callers never spend the budget (auth comes first).
		expect((await handleFavoritesList({ ...anonymous(), limiter })).status).toBe(401);
		expect(keys).toHaveLength(2);
		// A passing limiter lets the request through.
		const ok = { ...asUser(), limiter: { limit: async () => ({ success: true }) } };
		expect((await handleFavoritesList(ok)).status).toBe(200);
	});

	it("answers 400 on a malformed body and inserts nothing", async () => {
		const before = (await db.select().from(schema.favorites)).length;
		for (const body of [
			"not json",
			{ storyId: STORY_A },
			{ storyId: "", favorite: true },
			{ storyId: STORY_A, favorite: "yes" },
		]) {
			expect((await handleFavoriteToggle(post("/api/favorites", body), asUser())).status).toBe(400);
		}
		expect((await db.select().from(schema.favorites)).length).toBe(before);
	});
});

// ---------------------------------------------------------------------------
// Task 2.2 — progress
// ---------------------------------------------------------------------------

describe("progress (POST/GET /api/progress)", () => {
	it("answers 401 for anonymous saves and loads", async () => {
		expect(
			(
				await handleProgressSave(
					post("/api/progress", { chapterI18nId: CI_1, positionSec: 30 }),
					anonymous(),
				)
			).status,
		).toBe(401);
		expect(
			(
				await handleProgressLoad(
					new URL("https://fabaluna.com/api/progress?chapter=ci-1"),
					anonymous(),
				)
			).status,
		).toBe(401);
	});

	it("saves a position with the server receive time and loads it back", async () => {
		const before = Date.now();
		expect(
			(
				await handleProgressSave(
					post("/api/progress", { chapterI18nId: CI_1, positionSec: 30 }),
					asUser(),
				)
			).status,
		).toBe(204);
		const response = await handleProgressLoad(
			new URL(`https://fabaluna.com/api/progress?chapter=${CI_1}`),
			asUser(),
		);
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		const row = (await response.json()) as { positionS: number; updatedAt: number };
		expect(row.positionS).toBe(30);
		expect(row.updatedAt).toBeGreaterThanOrEqual(before);
	});

	it("overwrites on recency: the newest write wins (upsert, one row per chapter)", async () => {
		expect(
			(
				await handleProgressSave(
					post("/api/progress", { chapterI18nId: CI_1, positionSec: 90 }),
					asUser(),
				)
			).status,
		).toBe(204);
		const response = await handleProgressLoad(
			new URL(`https://fabaluna.com/api/progress?chapter=${CI_1}`),
			asUser(),
		);
		expect(response.status).toBe(200);
		expect(((await response.json()) as { positionS: number }).positionS).toBe(90);
		const rows = await db
			.select()
			.from(schema.progress)
			.where(eq(schema.progress.chapterI18nId, CI_1));
		expect(rows).toHaveLength(1);
	});

	it("keeps other users' and other chapters' rows apart", async () => {
		await handleProgressSave(
			post("/api/progress", { chapterI18nId: CI_2, positionSec: 10 }),
			asUser(),
		);
		await handleProgressSave(
			post("/api/progress", { chapterI18nId: CI_1, positionSec: 55 }),
			depsFor(async () => OTHER.id),
		);
		const mine = await handleProgressLoad(
			new URL(`https://fabaluna.com/api/progress?chapter=${CI_1}`),
			asUser(),
		);
		expect(((await mine.json()) as { positionS: number }).positionS).toBe(90);
		const other = await handleProgressLoad(
			new URL(`https://fabaluna.com/api/progress?chapter=${CI_1}`),
			depsFor(async () => OTHER.id),
		);
		expect(((await other.json()) as { positionS: number }).positionS).toBe(55);
	});

	it("answers 404 when saving for an unknown or draft chapter, and stores nothing", async () => {
		const before = (await db.select().from(schema.progress)).length;
		for (const chapterI18nId of ["no-such-chapter", CI_DRAFT, CI_DRAFT_STORY]) {
			const response = await handleProgressSave(
				post("/api/progress", { chapterI18nId, positionSec: 5 }),
				asUser(),
			);
			expect(response.status, chapterI18nId).toBe(404);
		}
		expect((await db.select().from(schema.progress)).length).toBe(before);
	});

	it("answers 429 with Retry-After when the per-user limiter refuses", async () => {
		const keys: string[] = [];
		const deps = {
			...asUser(),
			limiter: {
				limit: async ({ key }: { key: string }) => {
					keys.push(key);
					return { success: false };
				},
			},
		};
		const save = await handleProgressSave(
			post("/api/progress", { chapterI18nId: CI_1, positionSec: 5 }),
			deps,
		);
		expect(save.status).toBe(429);
		expect(save.headers.get("retry-after")).toBe("60");
		const load = await handleProgressLoad(
			new URL(`https://fabaluna.com/api/progress?chapter=${CI_1}`),
			deps,
		);
		expect(load.status).toBe(429);
		expect(keys).toEqual([USER.id, USER.id]);
	});

	it("answers 404 when no row exists and 400 on bad input", async () => {
		const missing = await handleProgressLoad(
			new URL("https://fabaluna.com/api/progress?chapter=none"),
			asUser(),
		);
		expect(missing.status).toBe(404);
		expect(
			(await handleProgressLoad(new URL("https://fabaluna.com/api/progress"), asUser())).status,
		).toBe(400);
		for (const body of [
			"not json",
			{ chapterI18nId: CI_1 },
			{ chapterI18nId: CI_1, positionSec: -1 },
			{ chapterI18nId: CI_1, positionSec: 86_401 },
			{ chapterI18nId: CI_1, positionSec: 1.5 },
		]) {
			expect((await handleProgressSave(post("/api/progress", body), asUser())).status).toBe(400);
		}
	});
});

// ---------------------------------------------------------------------------
// Task 2.3 — account deletion
// ---------------------------------------------------------------------------

/** Seed a full per-user footprint: every table the wipe must clear. */
async function seedUserFootprint(
	userId: string,
	email: string,
	options: { subscription?: string } = {},
): Promise<void> {
	const now = Date.now();
	await db.insert(schema.user).values({ id: userId, name: "Test", email });
	await db.insert(schema.session).values({
		id: `${userId}-session`,
		expiresAt: new Date(now + 86_400_000),
		token: `${userId}-token`,
		userId,
	});
	await db
		.insert(schema.account)
		.values({ id: `${userId}-account`, accountId: "google-x", providerId: "google", userId });
	await db.insert(schema.favorites).values({ userId, storyId: STORY_A, createdAt: now });
	await db
		.insert(schema.progress)
		.values({ userId, chapterI18nId: CI_1, positionS: 30, updatedAt: now });
	await db.insert(schema.emailPreferences).values({ userId, weeklyOptIn: true, updatedAt: now });
	await db
		.insert(schema.listenUserDays)
		.values({ day: "2026-11-28", userId, lang: "en", starts: 1, seconds: 300 });
	await db.insert(schema.verification).values({
		id: `${userId}-verification`,
		identifier: "accounts-test-verification",
		value: JSON.stringify({ type: "magic-link", email }),
		expiresAt: new Date(now + 300_000),
	});
	await db.insert(schema.listenEvents).values({
		id: `${userId}-event`,
		sessionId: "accounts-test-session",
		userId,
		chapterI18nId: CI_1,
		type: "completed",
		seconds: 300,
		at: now,
	});
	if (options.subscription) {
		await db.insert(schema.subscriptions).values({
			id: `${userId}-sub`,
			userId,
			provider: "paddle",
			providerSubId: `${userId}-sub-id`,
			status: options.subscription,
			lastEventAt: now,
			updatedAt: now,
		});
	}
}

describe("account deletion (POST /api/account/delete)", () => {
	it("answers 401 for anonymous requests", async () => {
		expect((await handleDeleteAccount(anonymous())).status).toBe(401);
	});

	it("refuses with 403 reauth_required when the sign-in is older than 15 minutes, deleting nothing", async () => {
		await cleanup();
		const id = "accounts-del-stale";
		await seedUserFootprint(id, `${id}@example.com`);
		for (const createdAt of [Date.now() - 16 * 60 * 1000, null]) {
			const response = await handleDeleteAccount({
				...depsFor(async () => id),
				getSessionCreatedAt: async () => createdAt,
			});
			expect(response.status).toBe(403);
			expect(((await response.json()) as { error: string }).error).toBe("reauth_required");
			expect(await db.select().from(schema.user).where(eq(schema.user.id, id))).toHaveLength(1);
		}
		// Just inside the window still deletes.
		const ok = await handleDeleteAccount({
			...depsFor(async () => id),
			getSessionCreatedAt: async () => Date.now() - 14 * 60 * 1000,
		});
		expect(ok.status).toBe(204);
		await cleanup();
	});

	it("refuses with 409 cancel-first while a subscription is active/trialing/past_due/paused", async () => {
		// `paused` resumes into charges at the provider (harden-review-findings 2.4).
		for (const status of ["active", "trialing", "past_due", "paused"]) {
			await cleanup();
			const id = `accounts-del-${status}`;
			const email = `${id}@example.com`;
			await seedUserFootprint(id, email, { subscription: status });
			const response = await handleDeleteAccount(depsFor(async () => id));
			expect(response.status).toBe(409);
			expect(((await response.json()) as { error: string }).error).toBe("cancel-first");
			// Nothing was wiped: the user row still exists.
			const users = await db.select().from(schema.user).where(eq(schema.user.id, id));
			expect(users).toHaveLength(1);
			await cleanup();
		}
	});

	it("deletes only when the subscription is not money-holding (canceled/none)", async () => {
		for (const subscription of ["canceled", undefined]) {
			await cleanup();
			const id = `accounts-del-ok-${subscription ?? "none"}`;
			const email = `${id}@example.com`;
			await seedUserFootprint(id, email, { subscription });
			const response = await handleDeleteAccount(depsFor(async () => id));
			expect(response.status).toBe(204);
			const users = await db.select().from(schema.user).where(eq(schema.user.id, id));
			expect(users).toHaveLength(0);
			if (subscription) {
				// The ended subscription row stays for bookkeeping, unlinked.
				const subs = await db
					.select()
					.from(schema.subscriptions)
					.where(eq(schema.subscriptions.id, `${id}-sub`));
				expect(subs).toHaveLength(1);
				expect(subs[0].userId).toBeNull();
			}
			await cleanup();
		}
	});

	it("wipes verification rows whose stored address differs from the user's only in case", async () => {
		await cleanup();
		const id = "accounts-del-case";
		const email = `${id}@example.com`;
		await seedUserFootprint(id, email);
		// The magic-link plugin stores the address AS TYPED.
		await db.insert(schema.verification).values({
			id: `${id}-verification-upper`,
			identifier: "accounts-test-verification-upper",
			value: JSON.stringify({ type: "magic-link", email: email.toUpperCase() }),
			expiresAt: new Date(Date.now() + 300_000),
		});
		await deleteAccountData(db, id);
		const left = await db
			.select()
			.from(schema.verification)
			.where(like(schema.verification.id, `${id}-%`));
		expect(left).toHaveLength(0);
		await cleanup();
	});

	it("wipes every per-user store in the one transaction, nulling listen_events.user_id", async () => {
		await cleanup();
		await seedUserFootprint(USER.id, USER.email);
		// A second user keeps their data (the wipe is per user, not global).
		await seedUserFootprint(OTHER.id, OTHER.email);

		expect((await handleDeleteAccount(asUser())).status).toBe(204);

		const expectGone = async (count: number, label: string) => {
			expect(count, label).toBe(0);
		};
		expectGone(
			(await db.select().from(schema.user).where(eq(schema.user.id, USER.id))).length,
			"user",
		);
		expectGone(
			(await db.select().from(schema.session).where(eq(schema.session.userId, USER.id))).length,
			"session",
		);
		expectGone(
			(await db.select().from(schema.account).where(eq(schema.account.userId, USER.id))).length,
			"account",
		);
		expectGone(
			(await db.select().from(schema.favorites).where(eq(schema.favorites.userId, USER.id))).length,
			"favorites",
		);
		expectGone(
			(await db.select().from(schema.progress).where(eq(schema.progress.userId, USER.id))).length,
			"progress",
		);
		expectGone(
			(
				await db
					.select()
					.from(schema.emailPreferences)
					.where(eq(schema.emailPreferences.userId, USER.id))
			).length,
			"email_preferences",
		);
		expectGone(
			(
				await db
					.select()
					.from(schema.listenUserDays)
					.where(eq(schema.listenUserDays.userId, USER.id))
			).length,
			"listen_user_days",
		);
		// Verification rows whose embedded JSON email matches: gone.
		expectGone(
			(
				await db
					.select()
					.from(schema.verification)
					.where(eq(schema.verification.identifier, "accounts-test-verification"))
			).filter((row) => (JSON.parse(row.value) as { email: string }).email === USER.email).length,
			"verification",
		);
		// The raw event keeps its aggregate role but loses the identity.
		const events = await db
			.select()
			.from(schema.listenEvents)
			.where(eq(schema.listenEvents.id, `${USER.id}-event`));
		expect(events).toHaveLength(1);
		expect(events[0].userId).toBeNull();

		// The other user is untouched — rows, session, and their event's user id.
		expect((await db.select().from(schema.user).where(eq(schema.user.id, OTHER.id))).length).toBe(
			1,
		);
		expect(
			(await db.select().from(schema.favorites).where(eq(schema.favorites.userId, OTHER.id)))
				.length,
		).toBe(1);
		const otherEvents = await db
			.select()
			.from(schema.listenEvents)
			.where(eq(schema.listenEvents.id, `${OTHER.id}-event`));
		expect(otherEvents[0].userId).toBe(OTHER.id);

		// The session cookie can no longer resolve: deps getSession is the
		// better-auth session read in production; the wipe removed the row.
		const sessions = await db
			.select()
			.from(schema.session)
			.where(eq(schema.session.userId, USER.id));
		expect(sessions).toHaveLength(0);
	});

	it("exposes deleteAccountData for direct use with the same result", async () => {
		await cleanup();
		await seedUserFootprint(USER.id, USER.email);
		await deleteAccountData(db, USER.id);
		expect((await db.select().from(schema.user).where(eq(schema.user.id, USER.id))).length).toBe(0);
	});
});

// ---------------------------------------------------------------------------
// harden-review-findings 2.5 — nightly purge of expired verification rows
// ---------------------------------------------------------------------------

describe("purgeExpiredVerifications", () => {
	it("deletes expired rows and keeps live ones", async () => {
		await cleanup();
		const now = Date.now();
		await db.insert(schema.verification).values([
			{
				id: "accounts-purge-expired",
				identifier: "accounts-purge",
				value: "{}",
				expiresAt: new Date(now - 1_000),
			},
			{
				id: "accounts-purge-live",
				identifier: "accounts-purge",
				value: "{}",
				expiresAt: new Date(now + 300_000),
			},
		]);
		const removed = await purgeExpiredVerifications(env.DB, now);
		expect(removed).toBeGreaterThanOrEqual(1);
		const left = await db
			.select({ id: schema.verification.id })
			.from(schema.verification)
			.where(eq(schema.verification.identifier, "accounts-purge"));
		expect(left.map((row) => row.id)).toEqual(["accounts-purge-live"]);
		await cleanup();
	});
});
