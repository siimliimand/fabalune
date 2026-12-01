import { describe, expect, it } from "vitest";
import {
	applicationTables,
	BACKUP_PAGE_SIZE,
	BACKUP_RETENTION_DAYS,
	backupKey,
	frameBackup,
	parseBackupKey,
	redactRow,
	retentionDeletions,
} from "../../src/lib/backup/plan";

// Pure functions: no bindings. These pins ARE the restore format — the
// runbook's restore procedure reads what this module writes (launch-free-mvp
// task 1.1).
describe("backup plan", () => {
	describe("applicationTables", () => {
		it("keeps every application table except session/verification, sorted", () => {
			expect(
				applicationTables([
					{ name: "session" },
					{ name: "user" },
					{ name: "stories" },
					{ name: "cron_heartbeats" },
				]),
			).toEqual(["cron_heartbeats", "stories", "user"]);
		});

		it("excludes session and verification (credentials, not data)", () => {
			expect(
				applicationTables([{ name: "verification" }, { name: "session" }, { name: "account" }]),
			).toEqual(["account"]);
		});

		it("excludes SQLite internals by prefix", () => {
			expect(applicationTables([{ name: "sqlite_sequence" }, { name: "user" }])).toEqual(["user"]);
		});

		it("excludes the migration ledgers by name", () => {
			// wrangler's ledger (a restore applies migrations first, so the
			// ledger must not be restored as data) and drizzle-kit's dev ledger.
			expect(
				applicationTables([{ name: "d1_migrations" }, { name: "__drizzle_migrations" }]),
			).toEqual([]);
		});

		it("excludes D1's internal _cf_ tables (remote D1 refuses to serve them)", () => {
			// The first staging run (2026-11-30) failed reading `_cf_KV` —
			// remote D1 answers SQLITE_AUTH (7500) while local miniflare reads
			// it fine, so tests alone did not catch it. It sorts first, so one
			// unfiltered row kills the whole export.
			expect(applicationTables([{ name: "_cf_KV" }, { name: "user" }])).toEqual(["user"]);
		});
	});

	describe("backupKey", () => {
		it("schemes <env>/<utc-date>/d1.jsonl", () => {
			const ms = Date.parse("2026-11-30T04:00:00.000Z");
			expect(backupKey("staging", ms)).toBe("staging/2026-11-30/d1.jsonl");
			expect(backupKey("production", ms)).toBe("production/2026-11-30/d1.jsonl");
		});

		it("buckets by UTC date, not the server's local zone", () => {
			// 2026-11-30 00:30 UTC is already the 30th; 23:30 UTC is still the 29th,
			// whatever the build machine's timezone says.
			expect(backupKey("staging", Date.parse("2026-11-30T00:30:00.000Z"))).toBe(
				"staging/2026-11-30/d1.jsonl",
			);
			expect(backupKey("staging", Date.parse("2026-11-29T23:30:00.000Z"))).toBe(
				"staging/2026-11-29/d1.jsonl",
			);
		});
	});

	describe("frameBackup", () => {
		const at = Date.parse("2026-11-30T04:00:01.500Z");

		it("emits a meta line first, then one {table,row} line per row", () => {
			const framed = frameBackup("staging", at, [
				{
					name: "user",
					rows: [
						{ id: "u1", email: "a@x.test" },
						{ id: "u2", email: "b@x.test" },
					],
				},
				{ name: "stories", rows: [] },
			]);
			const lines = framed.split("\n");
			expect(lines[lines.length - 1]).toBe(""); // trailing newline, no empty record
			const records = lines.slice(0, -1).map((line) => JSON.parse(line));

			expect(records[0]).toEqual({
				meta: {
					format: "fabaluna-d1-export/1",
					env: "staging",
					at: "2026-11-30T04:00:01.500Z",
					tables: [
						{ name: "user", rows: 2 },
						{ name: "stories", rows: 0 },
					],
				},
			});
			expect(records.slice(1)).toEqual([
				{ table: "user", row: { id: "u1", email: "a@x.test" } },
				{ table: "user", row: { id: "u2", email: "b@x.test" } },
			]);
		});

		it("frames values with quotes and newlines as JSON, not interpolation", () => {
			// The whole point of JSONL framing (design decision 3): escaping is
			// JSON's job — a hostile-looking value can never terminate a record.
			const framed = frameBackup("staging", at, [
				{ name: "user", rows: [{ note: 'quote " and\nnewline' }] },
			]);
			const rows = framed
				.split("\n")
				.slice(1, -1)
				.map((line) => JSON.parse(line));
			expect(rows).toEqual([{ table: "user", row: { note: 'quote " and\nnewline' } }]);
		});

		it("supports an empty database (meta line only)", () => {
			const framed = frameBackup("production", at, []);
			const records = framed
				.trimEnd()
				.split("\n")
				.map((line) => JSON.parse(line));
			expect(records).toHaveLength(1);
			expect(records[0].meta.tables).toEqual([]);
		});
	});

	describe("parseBackupKey", () => {
		it("parses our own shape under the given prefix", () => {
			expect(parseBackupKey("staging", "staging/2026-11-30/d1.jsonl")).toBe("2026-11-30");
		});

		it("rejects other prefixes, other files and malformed dates", () => {
			expect(parseBackupKey("staging", "production/2026-11-30/d1.jsonl")).toBeNull();
			expect(parseBackupKey("staging", "staging/2026-11-30/other.jsonl")).toBeNull();
			expect(parseBackupKey("staging", "staging/2026-11/d1.jsonl")).toBeNull();
			expect(parseBackupKey("staging", "staging/junk")).toBeNull();
		});
	});

	describe("retentionDeletions", () => {
		const keysFor = (dates: string[]) => dates.map((date) => `staging/${date}/d1.jsonl`);

		it("keeps the newest N dates and flags the rest for deletion", () => {
			const dates = Array.from({ length: 32 }, (_, i) => {
				const day = new Date(Date.parse("2026-10-01T00:00:00Z") + i * 86_400_000);
				return day.toISOString().slice(0, 10);
			});
			const deletions = retentionDeletions("staging", keysFor(dates));
			// Deletion order follows the newest-first scan; the SET is the oldest
			// two of 32.
			expect(deletions).toEqual(keysFor(dates.slice(0, 2)).reverse());
			expect(deletions).toHaveLength(32 - BACKUP_RETENTION_DAYS);
		});

		it("flags nothing when the history is within retention", () => {
			const dates = Array.from({ length: BACKUP_RETENTION_DAYS }, (_, i) =>
				new Date(Date.parse("2026-10-01T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10),
			);
			expect(retentionDeletions("staging", keysFor(dates))).toEqual([]);
		});

		it("never deletes keys from another environment's prefix", () => {
			// Defensive: the caller lists with a prefix, but a foreign key in the
			// list must still never come back as a deletion.
			const keys = [...keysFor(["2026-01-01", "2026-02-01"]), "production/2026-01-01/d1.jsonl"];
			expect(retentionDeletions("staging", keys, 1)).toEqual(["staging/2026-01-01/d1.jsonl"]);
		});

		it("never deletes keys it cannot parse (junk is left, not guessed at)", () => {
			const keys = ["staging/2026-01-01/d1.jsonl", "staging/junk", "staging/2026-02-01/old.jsonl"];
			expect(retentionDeletions("staging", keys, 1)).toEqual([]);
		});
	});

	describe("redactRow", () => {
		it("nulls OAuth tokens on account rows and keeps everything else", () => {
			const row = {
				id: "a1",
				provider_id: "google",
				account_id: "g-1",
				access_token: "at",
				refresh_token: "rt",
				id_token: "it",
				scope: "email",
			};
			expect(redactRow("account", row)).toEqual({
				id: "a1",
				provider_id: "google",
				account_id: "g-1",
				access_token: null,
				refresh_token: null,
				id_token: null,
				scope: "email",
			});
			expect(row.access_token).toBe("at"); // input not mutated
		});

		it("leaves other tables untouched", () => {
			const row = { id: "u1", access_token: "x" };
			expect(redactRow("user", row)).toBe(row);
		});
	});

	it("page size is a positive bounded number (executor pages by keyset)", () => {
		expect(BACKUP_PAGE_SIZE).toBeGreaterThan(0);
		expect(BACKUP_PAGE_SIZE).toBeLessThanOrEqual(1000);
	});
});
