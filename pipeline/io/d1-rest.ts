// The laptop→D1 client (add-pipeline-cli design decision 1): a thin, typed
// wrapper over the D1 REST API — POST /accounts/{id}/d1/database/{id}/query
// with parameterized statements and array batches. Chosen over the wrangler
// shell-out (no parameterized statements; hand-escaping story text is how
// injection bugs happen) and over pinning an old drizzle-orm for its removed
// d1-http driver. Drizzle remains the schema/migration tool; this client is
// the pipeline's write path — a handful of row-shaped statements, results
// zod-validated on read-back.

import { z } from "zod";

/** One parameterized statement. Params are positional ($1..$n is implicit). */
export type D1Statement = {
	sql: string;
	params?: ReadonlyArray<string | number | null>;
};

/** One query's slice of the D1 REST response. */
export type D1QueryResult<Row> = {
	results: Row[];
	meta: {
		changes: number;
		duration: number;
		rows_read: number;
		rows_written: number;
	};
};

const apiEnvelopeSchema = z.object({
	success: z.boolean(),
	errors: z
		.array(
			z.object({
				code: z.number().optional(),
				message: z.string().optional(),
			}),
		)
		.default([]),
	messages: z.array(z.unknown()).default([]),
	// D1's query endpoint returns one result object per statement, in order —
	// for a single statement too (result is an array of length 1).
	result: z.array(z.unknown()),
});

const queryResultShape = z.object({
	results: z.array(z.record(z.string(), z.unknown())),
	meta: z
		.object({
			changes: z.number().default(0),
			duration: z.number().default(0),
			rows_read: z.number().default(0),
			rows_written: z.number().default(0),
		})
		.partial()
		.default({}),
});

export class D1RestError extends Error {
	constructor(
		message: string,
		readonly status?: number,
	) {
		super(message);
		this.name = "D1RestError";
	}
}

export type D1ClientConfig = {
	accountId: string;
	apiToken: string;
	databaseId: string;
};

/** The D1 REST endpoint for a database (Cloudflare API v4). */
export function d1QueryUrl(config: D1ClientConfig): string {
	return `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/d1/database/${config.databaseId}/query`;
}

/**
 * Execute one or more parameterized statements. The REST endpoint accepts a
 * single query object per call ("Expected object, received array" on a
 * top-level array — verified live 2026-11-27), so an array batch runs as
 * sequential parameterized statements, in order. Batches are NOT
 * transactional — callers keep publish idempotent with manifest-predetermined
 * row ids (design decision 1) so a partial failure converges on re-run
 * instead of duplicating rows.
 *
 * `rowSchema` validates every row of the FIRST statement's results; pass a
 * passthrough schema for write batches you don't read back.
 */
export async function d1Query<Row>(
	config: D1ClientConfig,
	statements: D1Statement | D1Statement[],
	rowSchema: z.ZodType<Row>,
): Promise<Array<D1QueryResult<Row>>> {
	const list = Array.isArray(statements) ? statements : [statements];
	const results: Array<D1QueryResult<Row>> = [];
	for (const statement of list) {
		results.push(...(await d1QueryOnce(config, statement, rowSchema)));
	}
	return results;
}

async function d1QueryOnce<Row>(
	config: D1ClientConfig,
	statement: D1Statement,
	rowSchema: z.ZodType<Row>,
): Promise<Array<D1QueryResult<Row>>> {
	const response = await fetch(d1QueryUrl(config), {
		method: "POST",
		headers: {
			authorization: `Bearer ${config.apiToken}`,
			"content-type": "application/json",
		},
		body: JSON.stringify(statement),
	});
	const body: unknown = await response.json().catch(() => null);
	const envelope = apiEnvelopeSchema.safeParse(body);
	if (!response.ok || !envelope.success || !envelope.data.success) {
		// Surface the raw body: Cloudflare error shapes vary (query errors come
		// back as { error: … }, auth/rate errors as other envelopes) — the
		// operator needs the real message, not "unparseable".
		const raw = typeof body === "object" && body !== null
			? JSON.stringify(body).slice(0, 600)
			: String(body);
		throw new D1RestError(
			`D1 REST query failed (HTTP ${response.status}): ${raw}`,
			response.status,
		);
	}
	return envelope.data.result.map((entry) => {
		const parsed = queryResultShape.parse(entry);
		return {
			results: parsed.results.map((row) => rowSchema.parse(row)),
			meta: {
				changes: parsed.meta.changes ?? 0,
				duration: parsed.meta.duration ?? 0,
				rows_read: parsed.meta.rows_read ?? 0,
				rows_written: parsed.meta.rows_written ?? 0,
			},
		};
	});
}

/** Convenience: run one statement, return its rows. */
export async function d1Rows<Row>(
	config: D1ClientConfig,
	statement: D1Statement,
	rowSchema: z.ZodType<Row>,
): Promise<Row[]> {
	return (await d1Query(config, statement, rowSchema))[0]?.results ?? [];
}

/** Convenience: run write statements and ignore result rows. */
export async function d1Execute(
	config: D1ClientConfig,
	statements: D1Statement | D1Statement[],
): Promise<Array<D1QueryResult<Record<string, unknown>>>> {
	return d1Query(config, statements, z.record(z.string(), z.unknown()));
}
