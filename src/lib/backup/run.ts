import {
	applicationTables,
	BACKUP_PAGE_SIZE,
	backupKey,
	frameBackup,
	redactRow,
	retentionDeletions,
} from "./plan";

/**
 * The database backup executor (launch-free-mvp design decision 3): read
 * every application table out of D1 over the bindings, frame it as JSONL and
 * write ONE object to the backups bucket, then prune the environment prefix
 * to the retention window. Pure decisions live in ./plan.ts; this module is
 * Workers-runtime tested over local D1 + R2 (the workers suite).
 *
 * Failure posture: this executor THROWS — the scheduled branches are wrapped
 * by runGuarded (src/lib/jobs/heartbeat.ts), which logs, records a failed
 * heartbeat and never throws into the scheduled handler. A failed export
 * changes no application data and the next scheduled run proceeds.
 */

/** Bindings the executor needs — worker.ts passes them from the raw env. */
export type BackupDeps = {
	db: D1Database;
	bucket: R2Bucket;
	/** The DEPLOYMENT_ENV wrangler var: the key prefix ("staging"/"production"). */
	deploymentEnv: string;
};

/** What one run wrote — logged by the caller, and the heartbeat's context. */
export type BackupSummary = {
	key: string;
	tables: string[];
	rows: number;
	deletedKeys: string[];
};

/**
 * Application tables from sqlite_schema. The query filters to `type =
 * 'table'`; every exclusion rule (sqlite_% internals, the migration ledgers)
 * is owned by applicationTables in ./plan.ts, so future migrations ride
 * along without touching either file.
 */
async function discoverTables(db: D1Database): Promise<string[]> {
	const { results } = await db
		.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
		.all<{ name: string }>();
	return applicationTables(results);
}

/**
 * Column alias carrying the paging cursor; stripped from every row before
 * framing. `rowid` itself is not part of `SELECT *` unless a column aliases
 * it, so it is selected explicitly under a name no table uses.
 */
const CURSOR_COLUMN = "__backup_rowid";

/**
 * All rows of one table, keyset-paged on `rowid` in ascending order until a
 * short page (stable: LIMIT/OFFSET without ORDER BY may skip or repeat rows
 * between pages). Credential columns are redacted per row (./plan.ts). The
 * identifier is quoted (doubled inner quotes) — the name comes from
 * sqlite_schema, but quoting is free and makes the statement safe by
 * construction.
 */
async function readTableRows(
	db: D1Database,
	table: string,
): Promise<Array<Record<string, unknown>>> {
	const quoted = `"${table.replaceAll('"', '""')}"`;
	const rows: Array<Record<string, unknown>> = [];
	let cursor = Number.MIN_SAFE_INTEGER;
	for (;;) {
		const { results } = await db
			.prepare(
				`SELECT rowid AS ${CURSOR_COLUMN}, * FROM ${quoted} WHERE rowid > ? ORDER BY rowid LIMIT ?`,
			)
			.bind(cursor, BACKUP_PAGE_SIZE)
			.all<Record<string, unknown>>();
		for (const result of results) {
			const { [CURSOR_COLUMN]: rowid, ...row } = result;
			cursor = Number(rowid);
			rows.push(redactRow(table, row));
		}
		if (results.length < BACKUP_PAGE_SIZE) {
			return rows;
		}
	}
}

/** Keys currently under one environment's prefix (list loops past 1000). */
async function listPrefixKeys(bucket: R2Bucket, prefix: string): Promise<string[]> {
	const keys: string[] = [];
	let cursor: string | undefined;
	do {
		const page = await bucket.list({ prefix, cursor });
		keys.push(...page.objects.map((object) => object.key));
		cursor = page.truncated ? page.cursor : undefined;
	} while (cursor !== undefined);
	return keys;
}

/**
 * Run one export. Returns the summary of what landed; throws on any failure
 * (a read, the put, the prune) — the caller's guard owns the outcome.
 */
export async function runDatabaseBackup(
	deps: BackupDeps,
	nowMs: number = Date.now(),
): Promise<BackupSummary> {
	const tableNames = await discoverTables(deps.db);
	const tables = [];
	let rows = 0;
	for (const name of tableNames) {
		const tableRows = await readTableRows(deps.db, name);
		rows += tableRows.length;
		tables.push({ name, rows: tableRows });
	}

	const key = backupKey(deps.deploymentEnv, nowMs);
	// TODO(memory): the whole export is held in memory and written with one
	// put(). Fine for the launch catalog (well under the 128 MB isolate
	// limit); once the export nears tens of MB, stream it through an R2
	// multipart upload (createMultipartUpload, ≥5 MiB parts) table by table.
	await deps.bucket.put(key, frameBackup(deps.deploymentEnv, nowMs, tables), {
		httpMetadata: { contentType: "application/x-ndjson" },
	});

	// Retention over OUR prefix only: list the prefix, plan the deletions,
	// delete the planned keys. parseBackupKey's conservatism means malformed
	// or foreign objects are never deleted (design decision 3).
	const prefix = `${deps.deploymentEnv}/`;
	const existing = await listPrefixKeys(deps.bucket, prefix);
	const deletedKeys = retentionDeletions(deps.deploymentEnv, existing);
	if (deletedKeys.length > 0) {
		await deps.bucket.delete(deletedKeys);
	}

	return { key, tables: tableNames, rows, deletedKeys };
}
