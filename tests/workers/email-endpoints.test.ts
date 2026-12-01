/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema";
import { handleEmailPreferencesSave } from "../../src/lib/accounts/email-preferences";
import { unsubscribeByToken, weeklyOptInOf } from "../../src/lib/email/unsubscribe";
import { signUnsubscribeToken } from "../../src/lib/email/unsubscribe-token";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (the content-queries recipe). Every test file gets
// isolated storage, so applying the migrations here is safe.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

const USER = "ee-user-optin";
const USER_B = "ee-user-b";
const USER_C = "ee-user-c";
/** A user id with a valid token but no user row (a deleted account). */
const GHOST = "ee-user-ghost";
const KEY = "ee-test-signing-key";

const anonymous = () => ({ db, getSession: async () => null });
const asUser = (id: string) => ({ db, getSession: async () => id });

function post(body: unknown): Request {
	return new Request("https://fabaluna.com/api/email-preferences", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
}

async function preferenceOf(userId: string) {
	const rows = await db
		.select()
		.from(schema.emailPreferences)
		.where(eq(schema.emailPreferences.userId, userId));
	return rows[0] ?? null;
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
	await db
		.delete(schema.emailPreferences)
		.where(inArray(schema.emailPreferences.userId, [USER, USER_B, USER_C, GHOST]));
	// The token path only writes for users that exist (a deleted account's
	// ghost token is a no-op), so the fixtures carry real user rows.
	await db.delete(schema.user).where(inArray(schema.user.id, [USER, USER_B, USER_C]));
	await db
		.insert(schema.user)
		.values(
			[USER, USER_B, USER_C].map((id) => ({ id, name: "Email Test", email: `${id}@example.com` })),
		);
});

describe("POST /api/email-preferences (task 2.1)", () => {
	it("answers 401 for anonymous requests", async () => {
		expect(
			(await handleEmailPreferencesSave(post({ weeklyOptIn: true }), anonymous())).status,
		).toBe(401);
	});

	it("rejects unreadable and invalid bodies", async () => {
		const unreadable = new Request("https://x", { method: "POST", body: "not json" });
		expect((await handleEmailPreferencesSave(unreadable, asUser(USER))).status).toBe(400);
		expect(
			(await handleEmailPreferencesSave(post({ weeklyOptIn: "yes" }), asUser(USER))).status,
		).toBe(400);
	});

	it("upserts the opt-in with the server's updated_at", async () => {
		expect(
			(await handleEmailPreferencesSave(post({ weeklyOptIn: true }), asUser(USER))).status,
		).toBe(204);
		const row = await preferenceOf(USER);
		expect(row?.weeklyOptIn).toBe(true);
		expect(row?.updatedAt).toBeGreaterThan(0);
		expect(row?.lastEmailedAt).toBeNull();
	});

	it("clears last_emailed_at on off → on (the window restarts)", async () => {
		const stamped = Date.now() - 86_400_000;
		await db.insert(schema.emailPreferences).values({
			userId: USER_B,
			weeklyOptIn: false,
			updatedAt: stamped,
			lastEmailedAt: stamped,
		});
		expect(
			(await handleEmailPreferencesSave(post({ weeklyOptIn: true }), asUser(USER_B))).status,
		).toBe(204);
		const row = await preferenceOf(USER_B);
		expect(row?.weeklyOptIn).toBe(true);
		// A re-opt-in never leaves a stale window behind.
		expect(row?.lastEmailedAt).toBeNull();
	});

	it("turning off keeps the (inert) stamp and replays are no-ops", async () => {
		expect(
			(await handleEmailPreferencesSave(post({ weeklyOptIn: false }), asUser(USER_B))).status,
		).toBe(204);
		expect(
			(await handleEmailPreferencesSave(post({ weeklyOptIn: false }), asUser(USER_B))).status,
		).toBe(204);
		const row = await preferenceOf(USER_B);
		expect(row?.weeklyOptIn).toBe(false);
		expect(row?.updatedAt).toBeGreaterThan(0);
	});
});

describe("unsubscribeByToken (task 2.2)", () => {
	it("flips the preference off with no prior row, idempotently", async () => {
		const token = await signUnsubscribeToken(USER, KEY);
		expect((await unsubscribeByToken(db, token, KEY)).ok).toBe(true);
		expect(await weeklyOptInOf(db, USER)).toBe(false);
		// A repeated link visit confirms again and stays off.
		expect((await unsubscribeByToken(db, token, KEY)).ok).toBe(true);
		expect(await weeklyOptInOf(db, USER)).toBe(false);
	});

	it("flips an OPTED-IN preference off (the digest case)", async () => {
		await db.insert(schema.emailPreferences).values({
			userId: USER_C,
			weeklyOptIn: true,
			updatedAt: 1,
			lastEmailedAt: 2,
		});
		const token = await signUnsubscribeToken(USER_C, KEY);
		expect((await unsubscribeByToken(db, token, KEY)).ok).toBe(true);
		const row = await preferenceOf(USER_C);
		expect(row?.weeklyOptIn).toBe(false);
		// The stamp stays: inert while off, cleared on re-opt-in.
		expect(row?.lastEmailedAt).toBe(2);
	});

	it("is a no-op for a valid token whose user no longer exists", async () => {
		const token = await signUnsubscribeToken(GHOST, KEY);
		// Answers ok (the page does not reveal whether the account exists)…
		expect((await unsubscribeByToken(db, token, KEY)).ok).toBe(true);
		// …but writes nothing: no preference row resurrected for a wiped user.
		expect(await preferenceOf(GHOST)).toBeNull();
	});

	it("refuses tampered, wrong-key and malformed tokens without writing", async () => {
		const real = await signUnsubscribeToken(USER, KEY);
		const [payload, signature] = real.split(".");
		expect((await unsubscribeByToken(db, `${payload}x.${signature}`, KEY)).ok).toBe(false);
		expect((await unsubscribeByToken(db, real, "wrong-key")).ok).toBe(false);
		expect((await unsubscribeByToken(db, "garbage", KEY)).ok).toBe(false);
		// No rows appeared for the refusals (USER's row above predates this
		// describe; its state must be unchanged).
		expect(await weeklyOptInOf(db, USER)).toBe(false);
	});
});
