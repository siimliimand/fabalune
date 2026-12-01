/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { BACKUP_PAGE_SIZE, BACKUP_RETENTION_DAYS } from "../../src/lib/backup/plan";
import { runDatabaseBackup } from "../../src/lib/backup/run";
import { HEARTBEAT_JOBS, runGuarded } from "../../src/lib/jobs/heartbeat";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (the content-queries recipe). Every test file gets
// isolated storage (its own D1 and its own R2 bucket), so applying the
// migrations and planting objects here is safe.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;

// A fixed morning after the 04:00 UTC boundary, so the key scheme is
// deterministic for every assertion.
const NOW = Date.parse("2026-06-10T04:00:01.500Z");
const DAY = "2026-06-10";
const ENV_NAME = "staging";

const deps = () => ({ db: env.DB, bucket: env.BACKUPS_BUCKET, deploymentEnv: ENV_NAME });

async function seedApplicationRows(): Promise<void> {
	// One row in three real application tables (raw SQL: the fixtures only
	// need to EXIST in the export, and no FKs exist by design).
	await env.DB.prepare(
		"INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
	)
		.bind("backup-user-1", "Backup User", "backup-user@example.com", 0, NOW, NOW)
		.run();
	await env.DB.prepare(
		"INSERT INTO cron_heartbeats (job, day, outcome, finished_at) VALUES (?, ?, ?, ?)",
	)
		.bind(HEARTBEAT_JOBS.rollup, DAY, "ok", NOW)
		.run();
	await env.DB.prepare(
		"INSERT INTO stories (id, type, origin_lang, source_collection, pd_source_ref, pd_notes, original_author, age_min, age_max, free_chapters, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
	)
		.bind("backup-story-1", "tale", "en", "test", "test-ref", "", null, 3, 6, 1, "draft", NOW, NOW)
		.run();
}

/** Plant an export-shaped object at an arbitrary date in OUR prefix. */
async function plantExport(date: string): Promise<string> {
	const key = `${ENV_NAME}/${date}/d1.jsonl`;
	await env.BACKUPS_BUCKET.put(key, `{"meta":{"planted":"${date}"}}\n`);
	return key;
}

/** List every key in the test bucket (no prefix — catches prefix bleed). */
async function allKeys(): Promise<string[]> {
	const keys: string[] = [];
	let cursor: string | undefined;
	do {
		const page = await env.BACKUPS_BUCKET.list({ cursor });
		keys.push(...page.objects.map((object) => object.key));
		cursor = page.truncated ? page.cursor : undefined;
	} while (cursor !== undefined);
	return keys.sort();
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
});

describe("runDatabaseBackup (scheduled export)", () => {
	it("writes one JSONL export containing every application table", async () => {
		await seedApplicationRows();

		const summary = await runDatabaseBackup(deps(), NOW);
		expect(summary.key).toBe(`${ENV_NAME}/${DAY}/d1.jsonl`);

		const object = await env.BACKUPS_BUCKET.get(summary.key);
		expect(object).not.toBeNull();
		const lines = ((await object?.text()) ?? "").split("\n");
		expect(lines[lines.length - 1]).toBe("");
		const records = lines.slice(0, -1).map((line) => JSON.parse(line));

		// Meta: format, env, timestamp and EVERY application table with counts.
		const meta = records[0].meta;
		expect(meta.format).toBe("fabaluna-d1-export/1");
		expect(meta.env).toBe(ENV_NAME);
		expect(meta.at).toBe("2026-06-10T04:00:01.500Z");
		const tableNames = meta.tables.map((t: { name: string }) => t.name);
		// Real tables ride along… sorted, with row counts…
		expect(tableNames).toContain("user");
		expect(tableNames).toContain("stories");
		expect(tableNames).toContain("cron_heartbeats");
		expect(tableNames).toContain("listen_events");
		expect(tableNames).toEqual([...tableNames].sort());
		const userEntry = meta.tables.find((t: { name: string }) => t.name === "user");
		expect(userEntry.rows).toBe(1);
		// …while the migration ledger wrangler created is bookkeeping, not data.
		expect(tableNames).not.toContain("d1_migrations");

		// Row lines: every seeded row is there, framed as {table, row}.
		const userRows = records.filter((r: { table: string }) => r.table === "user");
		expect(userRows).toEqual([
			{
				table: "user",
				row: expect.objectContaining({ id: "backup-user-1", email: "backup-user@example.com" }),
			},
		]);
		const heartbeatRows = records.filter((r: { table: string }) => r.table === "cron_heartbeats");
		expect(heartbeatRows).toHaveLength(1);
		expect(heartbeatRows[0].row).toMatchObject({ job: HEARTBEAT_JOBS.rollup, outcome: "ok" });

		expect(summary.rows).toBe(3);
		expect(summary.tables).toEqual(tableNames);
	});

	it("prunes to retention inside its own prefix and never touches other prefixes", async () => {
		// A full retention window of OLD exports (all older than today's, which
		// the previous test already wrote — same file storage, same bucket) plus
		// one more than the window allows, and a foreign-prefix object.
		const oldDates = Array.from({ length: BACKUP_RETENTION_DAYS + 2 }, (_, i) => {
			const day = new Date(Date.parse("2026-01-01T00:00:00Z") + i * 86_400_000);
			return day.toISOString().slice(0, 10);
		});
		for (const date of oldDates) {
			await plantExport(date);
		}
		await env.BACKUPS_BUCKET.put("production/2026-01-01/d1.jsonl", "foreign\n");

		const summary = await runDatabaseBackup(deps(), Date.parse("2026-06-11T04:00:00.000Z"));
		expect(summary.key).toBe(`${ENV_NAME}/2026-06-11/d1.jsonl`);

		const keys = await allKeys();
		// The four oldest of the planted window are gone (the window plus the
		// first test's export is 34 keys under this prefix; retention keeps 30).
		expect(summary.deletedKeys).toEqual([
			`${ENV_NAME}/2026-01-04/d1.jsonl`,
			`${ENV_NAME}/2026-01-03/d1.jsonl`,
			`${ENV_NAME}/2026-01-02/d1.jsonl`,
			`${ENV_NAME}/2026-01-01/d1.jsonl`,
		]);
		// Exactly the retention window remains under our prefix…
		const ours = keys.filter((key) => key.startsWith(`${ENV_NAME}/`));
		expect(ours).toHaveLength(BACKUP_RETENTION_DAYS);
		// …including today's export and the previous test's (keptOld asserts
		// the newest planted export survived the cut)…
		expect(ours).toContain(summary.key);
		expect(ours).toContain(`${ENV_NAME}/2026-06-10/d1.jsonl`);
		expect(ours).toContain(`${ENV_NAME}/${oldDates[oldDates.length - 1]}/d1.jsonl`);
		// …and the foreign prefix is untouched.
		expect(keys).toContain("production/2026-01-01/d1.jsonl");
	});
});

describe("runDatabaseBackup privacy and paging", () => {
	it("omits session/verification, redacts OAuth tokens and pages every row once", async () => {
		await env.DB.prepare(
			"INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind("backup-session-1", NOW + 1000, "secret-session-token", NOW, NOW, "backup-user-1")
			.run();
		await env.DB.prepare(
			"INSERT INTO verification (id, identifier, value, expires_at) VALUES (?, ?, ?, ?)",
		)
			.bind("backup-verification-1", "magic-link-token", "{}", NOW + 1000)
			.run();
		await env.DB.prepare(
			"INSERT INTO account (id, account_id, provider_id, user_id, access_token, refresh_token, id_token, scope, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		)
			.bind(
				"backup-account-1",
				"g-1",
				"google",
				"backup-user-1",
				"at",
				"rt",
				"it",
				"email",
				NOW,
				NOW,
			)
			.run();
		// More rows than one page in a table keyed by text, so rowid order and
		// primary-key order differ: every row must still appear exactly once.
		const count = BACKUP_PAGE_SIZE * 2 + 7;
		await env.DB.prepare(
			`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
			 INSERT INTO cron_heartbeats (job, day, outcome, finished_at)
			 SELECT 'paging-' || (${count} - i), 'd', 'ok', i FROM n`,
		).run();

		const summary = await runDatabaseBackup(deps(), Date.parse("2026-06-12T04:00:00.000Z"));
		const object = await env.BACKUPS_BUCKET.get(summary.key);
		const records = ((await object?.text()) ?? "")
			.split("\n")
			.filter((line) => line !== "")
			.map((line) => JSON.parse(line));
		const tableNames = records[0].meta.tables.map((t: { name: string }) => t.name);
		expect(tableNames).not.toContain("session");
		expect(tableNames).not.toContain("verification");
		expect(records.some((r: { table?: string }) => r.table === "session")).toBe(false);

		const accounts = records.filter((r: { table?: string }) => r.table === "account");
		expect(accounts).toHaveLength(1);
		expect(accounts[0].row).toMatchObject({
			id: "backup-account-1",
			provider_id: "google",
			access_token: null,
			refresh_token: null,
			id_token: null,
			scope: "email",
		});
		expect(Object.keys(accounts[0].row)).not.toContain("__backup_rowid");

		const paged = records.filter(
			(r: { table?: string; row?: { job: string } }) =>
				r.table === "cron_heartbeats" && r.row?.job.startsWith("paging-"),
		);
		expect(paged).toHaveLength(count);
		expect(new Set(paged.map((r: { row: { job: string } }) => r.row.job)).size).toBe(count);
	});
});

describe("runGuarded (the scheduled branches' contract)", () => {
	it("records the finish time, not the start time", async () => {
		let t = NOW;
		await runGuarded(
			env.DB,
			"finish-time-probe",
			async () => {
				t += 5_000; // the branch takes five seconds
			},
			() => t,
		);
		const row = await env.DB.prepare("SELECT finished_at FROM cron_heartbeats WHERE job = ?")
			.bind("finish-time-probe")
			.first<{ finished_at: number }>();
		expect(row?.finished_at).toBe(NOW + 5_000);
	});

	it("records an ok heartbeat for a successful run", async () => {
		await runGuarded(
			env.DB,
			HEARTBEAT_JOBS.backup,
			async () => {},
			() => NOW,
		);
		const { results } = await env.DB.prepare(
			"SELECT job, day, outcome FROM cron_heartbeats WHERE job = ?",
		)
			.bind(HEARTBEAT_JOBS.backup)
			.all<{ job: string; day: string; outcome: string }>();
		expect(results).toEqual([{ job: HEARTBEAT_JOBS.backup, day: DAY, outcome: "ok" }]);
	});

	it("logs a failed export instead of throwing, and records the failed heartbeat", async () => {
		// A bucket whose put rejects stands in for any export failure (design
		// decision 3: logged, never thrown; no application data changes; the
		// next scheduled run proceeds).
		const failingBucket = {
			put: async () => {
				throw new Error("r2 down");
			},
		} as unknown as R2Bucket;

		await expect(
			runGuarded(
				env.DB,
				HEARTBEAT_JOBS.backup,
				async () => {
					await runDatabaseBackup(
						{ db: env.DB, bucket: failingBucket, deploymentEnv: ENV_NAME },
						NOW,
					);
				},
				() => NOW,
			),
		).resolves.toBeUndefined(); // the failure never escapes the branch

		const { results } = await env.DB.prepare(
			"SELECT outcome FROM cron_heartbeats WHERE job = ? AND day = ?",
		)
			.bind(HEARTBEAT_JOBS.backup, DAY)
			.all<{ outcome: string }>();
		// The upsert overwrote this day's earlier ok with failed.
		expect(results).toEqual([{ outcome: "failed" }]);
	});
});
