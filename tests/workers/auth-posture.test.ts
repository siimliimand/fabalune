/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { APIError } from "better-auth/api";
import { like } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema";
import { getAuth } from "../../src/lib/auth/server";

// The allowlist posture test (launch-free-mvp task 2.1): BOTH database hooks
// (user creation, session creation) are driven through the REAL getAuth
// construction — the same hooks better-auth itself invokes — in the two
// postures the launch change created: configured list (refuses strangers,
// exactly as before) and absent secret (open: every address passes, the
// launch posture). The magic-link sender's postures are pinned at unit level
// (magic-link-sender.test.ts); the hooks cannot share that seam because they
// live inside getAuth's closure, hence this workers-level construction.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

const STRANGER = "stranger@example.com";
const LISTED = "listmember@example.com";
const REMOVED = "removed@example.com";

const USER_ROW = {
	id: "auth-posture-user",
	name: "Auth Posture",
	email: LISTED,
	emailVerified: false,
	createdAt: new Date(),
	updatedAt: new Date(),
};

/** A minimal env for getAuth: the binding it reads plus the auth secret. */
function postureEnv(allowlist: string | undefined): CloudflareEnv {
	return {
		DB: env.DB,
		BETTER_AUTH_SECRET: "auth-posture-test-secret-0000000000000",
		...(allowlist === undefined ? {} : { AUTH_ALLOWED_EMAILS: allowlist }),
	} as CloudflareEnv;
}

/** The real hooks better-auth will run, for the given posture's env. */
async function hooksFor(allowlist: string | undefined) {
	const auth = getAuth(postureEnv(allowlist));
	const ctx = await auth.$context;
	const dbHooks = ctx.options.databaseHooks;
	return {
		userCreate: dbHooks?.user?.create?.before,
		sessionCreate: dbHooks?.session?.create?.before,
	};
}

/** Call a hook with a better-auth-shaped argument (the hook's own signature). */
function hookArg<T>(value: object): T {
	return value as T;
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
	await db.delete(schema.session).where(like(schema.session.userId, "auth-posture-%"));
	await db.delete(schema.user).where(like(schema.user.id, "auth-posture-%"));
	await db
		.insert(schema.user)
		.values([USER_ROW, { ...USER_ROW, id: "auth-posture-removed", email: REMOVED }]);
});

describe("allowlist hooks while AUTH_ALLOWED_EMAILS is CONFIGURED (unchanged posture)", () => {
	it("refuses to create a user for a stranger", async () => {
		const { userCreate } = await hooksFor(LISTED);
		await expect(
			userCreate?.(hookArg({ ...USER_ROW, id: "auth-posture-stranger", email: STRANGER })),
		).rejects.toThrow(APIError);
	});

	it("allows a user on the list", async () => {
		const { userCreate } = await hooksFor(LISTED);
		await expect(
			userCreate?.(hookArg({ ...USER_ROW, id: "auth-posture-stranger", email: LISTED })),
		).resolves.toBeUndefined();
	});

	it("refuses a session for a user whose email is not on the list", async () => {
		const { sessionCreate } = await hooksFor(LISTED);
		await expect(sessionCreate?.(hookArg({ userId: "auth-posture-removed" }))).rejects.toThrow(
			APIError,
		);
	});

	it("refuses a session whose user row is gone entirely", async () => {
		const { sessionCreate } = await hooksFor(LISTED);
		await expect(sessionCreate?.(hookArg({ userId: "auth-posture-nobody" }))).rejects.toThrow(
			APIError,
		);
	});
});

describe("allowlist hooks while the secret is ABSENT (the launch posture)", () => {
	it("creates a user for ANY address — open sign-in", async () => {
		const { userCreate } = await hooksFor(undefined);
		await expect(
			userCreate?.(hookArg({ ...USER_ROW, id: "auth-posture-stranger", email: STRANGER })),
		).resolves.toBeUndefined();
	});

	it("creates a session for any existing user", async () => {
		const { sessionCreate } = await hooksFor(undefined);
		await expect(
			sessionCreate?.(hookArg({ userId: "auth-posture-removed" })),
		).resolves.toBeUndefined();
	});

	it("still refuses a session whose user row is gone (unresolvable email is not an address)", async () => {
		// Openness is about ADDRESSES; a session pointing at no user resolves
		// to no email, and the hook refuses rather than guess.
		const { sessionCreate } = await hooksFor(undefined);
		await expect(sessionCreate?.(hookArg({ userId: "auth-posture-nobody" }))).rejects.toThrow(
			APIError,
		);
	});
});
