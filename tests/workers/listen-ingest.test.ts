/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema";
import { listenEvents } from "../../src/db/schema";
import { handleListen, MAX_BODY_BYTES, MAX_EVENT_SECONDS } from "../../src/lib/analytics/ingest";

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

/** chapter_i18n rows the ingest accepts (it drops unknown/unplayable ids). */
const PLAYABLE = ["ci-ingest-check", "ci-ingest-check-2", "ci-ingest-auth", "ci-ingest-clamp"];

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
	await db
		.delete(schema.chapterI18n)
		.where(inArray(schema.chapterI18n.id, [...PLAYABLE, "ci-ingest-draft"]));
	await db.insert(schema.chapterI18n).values([
		...PLAYABLE.map((id) => ({
			id,
			chapterId: `${id}-chapter`,
			lang: "en",
			title: id,
			textMd: "text",
			status: "published",
		})),
		{
			id: "ci-ingest-draft",
			chapterId: "ci-ingest-draft-chapter",
			lang: "en",
			title: "draft",
			textMd: "text",
			status: "draft",
		},
	]);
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
	it("drops events for unknown or unplayable chapter ids, keeping the rest", async () => {
		const response = await handleListen(
			listenRequest({
				events: [
					event({ chapterI18nId: "ci-ingest-check-2", type: "pct25" }),
					event({ chapterI18nId: "ci-does-not-exist" }),
					event({ chapterI18nId: "ci-ingest-draft" }),
				],
			}),
			{ db, getSession: async () => null },
		);
		expect(response.status).toBe(204);
		const spoofed = await db
			.select()
			.from(listenEvents)
			.where(inArray(listenEvents.chapterI18nId, ["ci-does-not-exist", "ci-ingest-draft"]));
		expect(spoofed).toHaveLength(0);
		const kept = await db
			.select()
			.from(listenEvents)
			.where(eq(listenEvents.chapterI18nId, "ci-ingest-check-2"));
		expect(kept.some((row) => row.type === "pct25")).toBe(true);
	});

	it("clamps per-event seconds to MAX_EVENT_SECONDS", async () => {
		const response = await handleListen(
			listenRequest({ events: [event({ chapterI18nId: "ci-ingest-clamp", seconds: 86_400 })] }),
			{ db, getSession: async () => null },
		);
		expect(response.status).toBe(204);
		const rows = await db
			.select()
			.from(listenEvents)
			.where(eq(listenEvents.chapterI18nId, "ci-ingest-clamp"));
		expect(rows[0].seconds).toBe(MAX_EVENT_SECONDS);
	});

	it("answers 413 for a body over the cap (declared or streamed)", async () => {
		const big = JSON.stringify({ events: [event()], pad: "x".repeat(MAX_BODY_BYTES) });
		expect(
			(await handleListen(listenRequest(big), { db, getSession: async () => null })).status,
		).toBe(413);
		// No Content-Length: a streamed body is cut off while reading.
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode(big));
				controller.close();
			},
		});
		const chunked = new Request("https://fabaluna.com/api/listen", {
			method: "POST",
			body: stream,
			// @ts-expect-error — workerd/undici need duplex for a stream body
			duplex: "half",
		});
		expect((await handleListen(chunked, { db, getSession: async () => null })).status).toBe(413);
	});

	it("answers 429 when the limiter refuses, before reading the body", async () => {
		const response = await handleListen(listenRequest({ events: [event()] }), {
			db,
			getSession: async () => null,
			limiter: { limit: async () => ({ success: false }) },
		});
		expect(response.status).toBe(429);
		expect(response.headers.get("retry-after")).toBe("60");
	});

	it("exercises the real LISTEN_LIMITER binding (60 per 60 s per IP)", async () => {
		const limiter = (
			env as Cloudflare.Env & {
				LISTEN_LIMITER: { limit: (i: { key: string }) => Promise<{ success: boolean }> };
			}
		).LISTEN_LIMITER;
		let refused = 0;
		for (let i = 0; i < 61; i++) {
			const { success } = await limiter.limit({ key: "203.0.113.77" });
			if (!success) refused++;
		}
		expect(refused).toBeGreaterThanOrEqual(1);
	});
});
