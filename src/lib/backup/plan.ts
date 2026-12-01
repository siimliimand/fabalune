/**
 * Pure backup logic (launch-free-mvp design decision 3) — everything the
 * scheduled database export needs that can be decided without bindings:
 *
 *   - table discovery: which sqlite_schema rows are application tables;
 *   - JSONL framing: one meta line, then `{table, row}` per application row;
 *   - the object key scheme: `<deployment-env>/<utc-date>/d1.jsonl`;
 *   - retention: keep the newest N date keys per environment prefix.
 *
 * The executor that drives these over the real bindings lives in ./run.ts
 * (Workers-runtime tested); keeping this module pure keeps the framing and
 * retention rules unit-testable and pins the restore format the runbook
 * documents.
 *
 * JSON framing sidesteps SQL-escaping bugs entirely: a restore replays the
 * `{table, row}` lines with INSERT OR REPLACE — no statement is ever built
 * from a string containing data. D1 rows arrive as column-name-keyed objects,
 * which serialize directly.
 */

/**
 * Rows fetched per pagination query. The executor pages by keyset on `rowid`
 * (`WHERE rowid > ? ORDER BY rowid LIMIT ?`) until a short page — a stable
 * order, so no row is skipped or repeated between pages. No table is
 * WITHOUT ROWID (checked against drizzle/ migrations); a future one would
 * need primary-key paging.
 */
export const BACKUP_PAGE_SIZE = 500;

/** Daily exports kept per environment prefix; older date keys are deleted. */
export const BACKUP_RETENTION_DAYS = 30;

/**
 * The JSONL format label in the meta line. Bump when the framing changes in a
 * way a restore procedure must know about.
 */
export const BACKUP_FORMAT = "fabaluna-d1-export/1";

/**
 * Tables excluded from the export — bookkeeping, not application data:
 *   - `sqlite_%`: SQLite internals (e.g. `sqlite_sequence`).
 *   - `_cf_%`: D1's internal tables (e.g. `_cf_KV`). Remote D1 refuses to
 *     serve reads of these with `SQLITE_AUTH` (code 7500) while the local
 *     miniflare runtime reads them fine — the first staging run (2026-11-30)
 *     failed exactly there, so the prefix is excluded outright.
 *   - `d1_migrations`: wrangler's migration ledger (a restore applies
 *     migrations FIRST, then replays data — the ledger must not be restored
 *     as if it were data, or wrangler would skip migrations it thinks ran).
 *   - `__drizzle_migrations`: drizzle-kit's local dev ledger, same reasoning.
 *   - `session`, `verification` (better-auth): live session tokens and
 *     pending magic-link tokens are credentials, not data worth restoring —
 *     a restore simply signs everyone out and expires pending links, while a
 *     leaked export could otherwise replay them (harden-review-findings 1.4).
 *
 * Everything else in sqlite_schema rides along, so future migrations are
 * backed up without touching this module (design decision 3). The OpenNext
 * tag-cache table is not here because it lives in a DIFFERENT database
 * (NEXT_TAG_CACHE_D1), which the backup never reads.
 */
const INTERNAL_TABLE_NAMES = new Set([
	"d1_migrations",
	"__drizzle_migrations",
	"session",
	"verification",
]);

/**
 * Credential columns nulled in the export, per table: the OAuth tokens
 * better-auth keeps on `account` (and the unused `password` hash column, for
 * the same reason). A restored account still links its provider by
 * `provider_id`/`account_id`; the tokens are re-issued at the next sign-in.
 */
const REDACTED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
	account: ["access_token", "refresh_token", "id_token", "password"],
};

/**
 * The row as it goes into the export: credential columns of
 * {@link REDACTED_COLUMNS} set to null (present-but-null, so the restore's
 * column list stays the table's), every other value untouched.
 */
export function redactRow(table: string, row: Record<string, unknown>): Record<string, unknown> {
	const columns = REDACTED_COLUMNS[table];
	if (columns === undefined) {
		return row;
	}
	const redacted = { ...row };
	for (const column of columns) {
		if (column in redacted) {
			redacted[column] = null;
		}
	}
	return redacted;
}

/**
 * Application table names from `sqlite_schema` rows (rows shaped
 * `{ name }`, `type = 'table'`), sorted for deterministic framing. Callers
 * query `SELECT name FROM sqlite_schema WHERE type = 'table'` and pass the
 * results; this module owns every exclusion rule.
 */
export function applicationTables(rows: Array<{ name: string }>): string[] {
	return rows
		.map((row) => row.name)
		.filter(
			(name) =>
				!name.startsWith("sqlite_") && !name.startsWith("_cf_") && !INTERNAL_TABLE_NAMES.has(name),
		)
		.sort();
}

/** The UTC calendar day 'YYYY-MM-DD' containing `nowMs`. */
export function backupDateKey(nowMs: number): string {
	return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * The export object key: `<env>/<utc-date>/d1.jsonl` (design decision 3).
 * `deploymentEnv` comes from the DEPLOYMENT_ENV wrangler var — "staging" and
 * "production" share one bucket under distinct prefixes.
 */
export function backupKey(deploymentEnv: string, nowMs: number): string {
	return `${deploymentEnv}/${backupDateKey(nowMs)}/d1.jsonl`;
}

/** One application table's rows for the framing call. */
export type BackupTable = {
	name: string;
	rows: Array<Record<string, unknown>>;
};

/**
 * Frame the export as JSONL: line 1 is the meta object (format, environment,
 * timestamp, per-table row counts); every following line is
 * `{"table": "<name>", "row": {...}}`. One JSON value per line so a restore
 * can stream the object with `for await (const line of body)` and stop lines
 * never corrupt their neighbours. Tables appear in the order given (the
 * executor passes applicationTables' sorted order); rows keep query order.
 */
export function frameBackup(deploymentEnv: string, nowMs: number, tables: BackupTable[]): string {
	const meta = {
		meta: {
			format: BACKUP_FORMAT,
			env: deploymentEnv,
			at: new Date(nowMs).toISOString(),
			tables: tables.map((table) => ({ name: table.name, rows: table.rows.length })),
		},
	};
	const lines = [JSON.stringify(meta)];
	for (const table of tables) {
		for (const row of table.rows) {
			lines.push(JSON.stringify({ table: table.name, row }));
		}
	}
	return `${lines.join("\n")}\n`;
}

/**
 * Parse a key of OUR shape under `deploymentEnv`'s prefix back to its date,
 * or null for anything else. Retention deletes ONLY keys this function
 * parses — a malformed or foreign object under the prefix is never deleted
 * (conservative: junk is left for manual cleanup rather than guessed at).
 */
export function parseBackupKey(deploymentEnv: string, key: string): string | null {
	const prefix = `${deploymentEnv}/`;
	if (!key.startsWith(prefix)) {
		return null;
	}
	const rest = key.slice(prefix.length);
	const match = /^(\d{4}-\d{2}-\d{2})\/d1\.jsonl$/.exec(rest);
	return match ? match[1] : null;
}

/**
 * Retention plan (design decision 3): from the keys under one environment's
 * prefix, the full keys whose date is older than the newest `keep` dates.
 * Conforming keys from OTHER prefixes (handed in by mistake) and
 * non-conforming keys are never returned — same-prefix deletion only.
 * Same-date duplicates are impossible by construction (one object per run),
 * but if they appear every copy shares the date and is treated as one.
 */
export function retentionDeletions(
	deploymentEnv: string,
	keys: string[],
	keep: number = BACKUP_RETENTION_DAYS,
): string[] {
	const dated: Array<{ key: string; date: string }> = [];
	for (const key of keys) {
		const date = parseBackupKey(deploymentEnv, key);
		if (date !== null) {
			dated.push({ key, date });
		}
	}
	dated.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
	const cutoff = dated[keep - 1]?.date;
	if (cutoff === undefined) {
		return [];
	}
	return dated.filter((entry) => entry.date < cutoff).map((entry) => entry.key);
}
