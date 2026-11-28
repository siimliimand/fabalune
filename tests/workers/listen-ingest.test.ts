/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema";
import { listenEvents } from "../../src/db/schema";
import { handleListen } from "../../src/lib/analytics/ingest";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (the content-queries recipe). Every test file gets
// isolated storage, so applying the migrations here is safe.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

/** A POST /api/listen request carrying `body` (object → JSON, string → raw). */
function listenRequest(body: unknown): Request {
	return new Request("https://fabaluna.com/api/listen", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
}

/** One valid event, with per-test overrides. */
function event(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		sessionId: "11111111-2222-3333-4444-555555555555",
		chapterI18nId: "ci-ingest-check",
		type: "started",
		seconds: 0,
		...overrides,
	};
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
});

describe("handleListen (POST /api/listen)", () => {
	it("stores a valid anonymous batch with the user id left null and server time", async () => {
		const before = Date.now();
		const response = await handleListen(
			listenRequest({
				events: [
					event(),
					event({ type: "completed", seconds: 12, chapterI18nId: "ci-ingest-check-2" }),
				],
			}),
			{ db, getSession: async () => null },
		);
		expect(response.status).toBe(204);

		const rows = await db
			.select()
			.from(listenEvents)
			.where(eq(listenEvents.chapterI18nId, "ci-ingest-check"));
		expect(rows).toHaveLength(1);
		expect(rows[0].userId).toBeNull();
		expect(rows[0].sessionId).toBe("11111111-2222-3333-4444-555555555555");
		expect(rows[0].type).toBe("started");
		expect(rows[0].seconds).toBe(0);
		// `at` is the server's receive time — set here, not by the client.
		expect(rows[0].at).toBeGreaterThanOrEqual(before);
	});

	it("attaches the signed-in user id server-side and ignores a spoofed one", async () => {
		const response = await handleListen(
			listenRequest({ events: [event({ chapterI18nId: "ci-ingest-auth", userId: "attacker" })] }),
			{ db, getSession: async () => "user-real" },
		);
		expect(response.status).toBe(204);

		const rows = await db
			.select()
			.from(listenEvents)
			.where(eq(listenEvents.chapterI18nId, "ci-ingest-auth"));
		expect(rows).toHaveLength(1);
		// The session's id wins; the body's `userId` key is not even a schema
		// field (zod strips it) — events cannot be attributed to another
		// account (design decision 2).
		expect(rows[0].userId).toBe("user-real");
	});

	it("answers 400 on an unknown event type", async () => {
		const response = await handleListen(
			listenRequest({ events: [event({ type: "everything" })] }),
			{ db, getSession: async () => null },
		);
		expect(response.status).toBe(400);
	});

	it("answers 400 on an oversized batch (more than 20 events)", async () => {
		const events = Array.from({ length: 21 }, () => event());
		const response = await handleListen(listenRequest({ events }), {
			db,
			getSession: async () => null,
		});
		expect(response.status).toBe(400);
	});

	it("answers 400 on an empty batch and on malformed JSON", async () => {
		expect(
			(await handleListen(listenRequest({ events: [] }), { db, getSession: async () => null }))
				.status,
		).toBe(400);
		expect(
			(await handleListen(listenRequest("not json at all"), { db, getSession: async () => null }))
				.status,
		).toBe(400);
	});

	it("answers 400 on unbounded or negative seconds", async () => {
		for (const seconds of [-1, 86_401, 1.5]) {
			const response = await handleListen(listenRequest({ events: [event({ seconds })] }), {
				db,
				getSession: async () => null,
			});
			expect(response.status).toBe(400);
		}
	});

	it("answers 400 on unbounded field lengths", async () => {
		const response = await handleListen(
			listenRequest({ events: [event({ sessionId: "x".repeat(65) })] }),
			{ db, getSession: async () => null },
		);
		expect(response.status).toBe(400);
	});

	it("inserts nothing when validation fails", async () => {
		const rows = await db.select().from(listenEvents);
		const countBefore = rows.length;
		await handleListen(listenRequest({ events: [event({ type: "nope" })] }), {
			db,
			getSession: async () => null,
		});
		const rowsAfter = await db.select().from(listenEvents);
		expect(rowsAfter).toHaveLength(countBefore);
		expect(schema.listenEvents).toBeDefined();
	});
});
