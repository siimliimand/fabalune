/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema";
import { listenEvents, listenRollups, voiceSampleDays, voiceSamples } from "../../src/db/schema";
import { utcDay } from "../../src/lib/analytics/rollup";
import { handleSampleListen, SAMPLE_MAX_BODY_BYTES } from "../../src/lib/analytics/sample-ingest";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding. Every test file gets isolated storage.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

const LIVE = "vs-live-en";
const DRAFT = "vs-draft-en";
const RETIRED = "vs-retired-en";

function sampleRequest(body: unknown): Request {
	return new Request("https://fabaluna.com/api/listen/sample", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
}

function fixture(id: string, lang: string, status: string) {
	return {
		id,
		lang,
		sourceAudioAssetId: `${id}-asset`,
		startMs: 0,
		endMs: 40_000,
		r2Key: `samples/${lang}/${id}.mp3`,
		bytes: 1000,
		durationS: 40,
		status,
		createdAt: Date.now(),
	};
}

async function dayRows(sampleId: string) {
	return db.select().from(voiceSampleDays).where(eq(voiceSampleDays.sampleId, sampleId));
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
	await db
		.insert(voiceSamples)
		.values([
			fixture(LIVE, "en", "live"),
			fixture(DRAFT, "en", "draft"),
			fixture(RETIRED, "en", "retired"),
		]);
});

describe("handleSampleListen (POST /api/listen/sample)", () => {
	it("counts a start on the live sample, day and lang from the server/row", async () => {
		const response = await handleSampleListen(sampleRequest({ sampleId: LIVE, type: "start" }), {
			db,
		});
		expect(response.status).toBe(204);
		const rows = await dayRows(LIVE);
		expect(rows).toEqual([
			{ day: utcDay(Date.now()), sampleId: LIVE, lang: "en", starts: 1, completions: 0 },
		]);
	});

	it("counts a complete and accumulates both into the one day row (upsert)", async () => {
		await handleSampleListen(sampleRequest({ sampleId: LIVE, type: "complete" }), { db });
		await handleSampleListen(sampleRequest({ sampleId: LIVE, type: "start" }), { db });
		const rows = await dayRows(LIVE);
		expect(rows).toHaveLength(1);
		expect(rows[0].starts).toBe(2);
		expect(rows[0].completions).toBe(1);
	});

	it("drops draft, retired and unknown ids with 204 and no row", async () => {
		for (const sampleId of [DRAFT, RETIRED, "vs-does-not-exist"]) {
			const response = await handleSampleListen(sampleRequest({ sampleId, type: "start" }), {
				db,
			});
			expect(response.status).toBe(204);
			expect(await dayRows(sampleId)).toHaveLength(0);
		}
	});

	it("answers 400 on a bad type, a missing id, an oversized id and malformed JSON", async () => {
		const bodies: unknown[] = [
			{ sampleId: LIVE, type: "everything" },
			{ type: "start" },
			{ sampleId: "", type: "start" },
			{ sampleId: "x".repeat(65), type: "start" },
			"not json at all",
		];
		for (const body of bodies) {
			expect((await handleSampleListen(sampleRequest(body), { db })).status).toBe(400);
		}
	});

	it("answers 413 for a body over the cap (declared or streamed)", async () => {
		const big = JSON.stringify({
			sampleId: LIVE,
			type: "start",
			pad: "x".repeat(SAMPLE_MAX_BODY_BYTES),
		});
		expect((await handleSampleListen(sampleRequest(big), { db })).status).toBe(413);
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode(big));
				controller.close();
			},
		});
		const chunked = new Request("https://fabaluna.com/api/listen/sample", {
			method: "POST",
			body: stream,
			// @ts-expect-error — workerd/undici need duplex for a stream body
			duplex: "half",
		});
		expect((await handleSampleListen(chunked, { db })).status).toBe(413);
	});

	it("answers 429 when the limiter refuses, before reading the body", async () => {
		const response = await handleSampleListen(sampleRequest({ sampleId: LIVE, type: "start" }), {
			db,
			limiter: { limit: async () => ({ success: false }) },
		});
		expect(response.status).toBe(429);
		expect(response.headers.get("retry-after")).toBe("60");
		// Refused events are not counted.
		expect((await dayRows(LIVE))[0].starts).toBe(2);
	});

	it("never writes the gate tables: listen_events and listen_rollups stay empty", async () => {
		expect(await db.select().from(listenEvents)).toHaveLength(0);
		expect(await db.select().from(listenRollups)).toHaveLength(0);
	});
});
