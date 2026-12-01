/**
 * Length-bucket thresholds in estimated listening minutes (add-content-model
 * design decision 5): under 6 / 6–10 / over 10. Tales of 900–1,400 words sit
 * in the middle bucket at reading pace. A starting point — tunable without a
 * migration.
 *
 * A PURE module (no database imports): the query layer's SQL filter
 * (src/db/queries/content.ts) and the client-side catalog filter
 * (src/lib/catalog-filters.ts, bundled into a client component) both read
 * these, so the two sides cannot drift and the client bundle never pulls in
 * the query layer.
 */
export const LENGTH_BUCKET_THRESHOLDS = {
	shortMaxMinutes: 6,
	mediumMaxMinutes: 10,
} as const;

export type LengthBucket = "short" | "medium" | "long";
