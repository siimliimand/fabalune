/**
 * The gate and payback metric queries (add-listen-tracking task 3.3, design
 * decisions 7–8) — the numbers the roadmap's stop/continue gates are decided
 * from. One SQL source again: plan builders produce raw parameterized
 * statements (the rollup module's shape), executed identically by the Worker
 * binding (tests) or the pipeline's D1 REST client (`pnpm metrics gates` —
 * scripts/metrics.ts, design decision 9).
 *
 * Definitions are pinned here exactly as the gates use them:
 * - Tale completion share = completions ÷ starts over `tale` rollups only
 *   (books are excluded; a tale completes or it does not).
 * - Chapter-2 progression = starts(chapter 2) ÷ starts(chapter 1) over
 *   books. Anonymous listeners cannot be tracked across chapters, so this is
 *   a starts ratio, not distinct-listener pairing — the autoplay handoff
 *   makes chapter-2 starts follow chapter-1 sessions, which is what the gate
 *   means.
 * - Checkout starts per paywall view = the two rollup counters' ratio. Zeros
 *   until C14/C15 emit the events (LockedPanel is a server component; its
 *   view beacon belongs with the paywall stage's UI work).
 * - Paying share of monthly listeners = distinct signed-in listeners
 *   (`listen_user_days`, trailing window, per language) holding an active
 *   subscription row at period end.
 * - 7-day return share = first-time listeners who listen again within 7
 *   days of their first day (the site plan's engagement row).
 * - Payback = Σ `audio_assets.cost_micros_usd` through `chapter_i18n` (the
 *   pipeline's ledger, real since the first title) against cumulative
 *   `language_revenue` (listening-analytics "Revenue attribution recording";
 *   owner-recorded until billing attribution is automatic).
 *
 * Division by zero never produces NaN: an empty denominator returns `null`
 * ("not measurable yet"), never a lie.
 */

import { z } from "zod";
import { DAY_MS } from "./constants";
import { type SqlPlan, utcDay } from "./rollup";

/** The inclusive UTC start day of a trailing `days`-day window ending at `nowMs`. */
export function startDayFor(days: number, nowMs: number): string {
	return utcDay(nowMs - (days - 1) * DAY_MS);
}

/**
 * The read executor's shape: run one plan, return its raw rows. The binding
 * side wraps `d1.prepare(...).all()`, the REST side wraps `d1Rows`.
 */
export type MetricRead = (plan: SqlPlan) => Promise<Array<Record<string, unknown>>>;

// ---------------------------------------------------------------------------
// Counter rows (every metric reads one small row; zod keeps D1 honest)
// ---------------------------------------------------------------------------

const startsRowSchema = z.object({
	starts: z.number(),
	completions: z.number(),
});
const chapterRowSchema = z.object({
	chapter1Starts: z.number(),
	chapter2Starts: z.number(),
});
const funnelRowSchema = z.object({
	paywallViews: z.number(),
	checkoutStarts: z.number(),
});
const payingRowSchema = z.object({
	listeners: z.number(),
	paying: z.number(),
});
const returnRowSchema = z.object({
	listeners: z.number(),
	returned: z.number(),
});
const costRowSchema = z.object({ costMicros: z.number() });
const revenueRowSchema = z.object({ netMicros: z.number(), months: z.number() });

async function readOne<Row>(read: MetricRead, plan: SqlPlan, schema: z.ZodType<Row>): Promise<Row> {
	const rows = await read(plan);
	if (rows.length !== 1) {
		throw new Error(`metric query expected exactly one row, got ${rows.length}`);
	}
	return schema.parse(rows[0]);
}

// ---------------------------------------------------------------------------
// Gate metrics
// ---------------------------------------------------------------------------

const taleCompletionSql = `SELECT
	COALESCE(SUM(r.starts), 0) AS starts,
	COALESCE(SUM(r.completions), 0) AS completions
FROM listen_rollups AS r
JOIN stories AS s ON s.id = r.story_id
WHERE s.type = 'tale' AND r.lang = ? AND r.day >= ?`;

export function taleCompletionPlan(lang: string, startDay: string): SqlPlan {
	return { sql: taleCompletionSql, params: [lang, startDay] };
}

export async function taleCompletion(
	read: MetricRead,
	lang: string,
	startDay: string,
): Promise<{ starts: number; completions: number; share: number | null }> {
	const row = await readOne(read, taleCompletionPlan(lang, startDay), startsRowSchema);
	return { ...row, share: row.starts > 0 ? row.completions / row.starts : null };
}

const chapterProgressionSql = `SELECT
	COALESCE(SUM(CASE WHEN c.number = 1 THEN r.starts ELSE 0 END), 0) AS "chapter1Starts",
	COALESCE(SUM(CASE WHEN c.number = 2 THEN r.starts ELSE 0 END), 0) AS "chapter2Starts"
FROM listen_rollups AS r
JOIN stories AS s ON s.id = r.story_id
JOIN chapters AS c ON c.id = r.chapter_id
WHERE s.type = 'book' AND r.lang = ? AND r.day >= ?`;

export function chapterProgressionPlan(lang: string, startDay: string): SqlPlan {
	return { sql: chapterProgressionSql, params: [lang, startDay] };
}

export async function chapterProgression(
	read: MetricRead,
	lang: string,
	startDay: string,
): Promise<{ chapter1Starts: number; chapter2Starts: number; ratio: number | null }> {
	const row = await readOne(read, chapterProgressionPlan(lang, startDay), chapterRowSchema);
	return {
		...row,
		ratio: row.chapter1Starts > 0 ? row.chapter2Starts / row.chapter1Starts : null,
	};
}

const funnelSql = `SELECT
	COALESCE(SUM(r.paywall_views), 0) AS "paywallViews",
	COALESCE(SUM(r.checkout_starts), 0) AS "checkoutStarts"
FROM listen_rollups AS r
WHERE r.lang = ? AND r.day >= ?`;

export function checkoutPerPaywallViewPlan(lang: string, startDay: string): SqlPlan {
	return { sql: funnelSql, params: [lang, startDay] };
}

export async function checkoutPerPaywallView(
	read: MetricRead,
	lang: string,
	startDay: string,
): Promise<{ paywallViews: number; checkoutStarts: number; perView: number | null }> {
	const row = await readOne(read, checkoutPerPaywallViewPlan(lang, startDay), funnelRowSchema);
	return { ...row, perView: row.paywallViews > 0 ? row.checkoutStarts / row.paywallViews : null };
}

/** An active subscription at period end: live status, unexpired period (or open-ended). */
const ACTIVE_STATUS = "('active', 'trialing')";

const payingShareSql = `SELECT
	COUNT(DISTINCT ud.user_id) AS listeners,
	COUNT(DISTINCT CASE WHEN s.user_id IS NOT NULL THEN ud.user_id END) AS paying
FROM listen_user_days AS ud
LEFT JOIN subscriptions AS s
	ON s.user_id = ud.user_id
	AND s.status IN ${ACTIVE_STATUS}
	AND (s.current_period_end IS NULL OR s.current_period_end >= ?)
WHERE ud.lang = ? AND ud.day >= ?`;

export function payingSharePlan(lang: string, startDay: string, nowMs: number): SqlPlan {
	return { sql: payingShareSql, params: [nowMs, lang, startDay] };
}

export async function payingShare(
	read: MetricRead,
	lang: string,
	startDay: string,
	nowMs: number,
): Promise<{ listeners: number; paying: number; share: number | null }> {
	const row = await readOne(read, payingSharePlan(lang, startDay, nowMs), payingRowSchema);
	return { ...row, share: row.listeners > 0 ? row.paying / row.listeners : null };
}

const returnShareSql = `WITH firsts AS (
	SELECT user_id, MIN(day) AS first_day
	FROM listen_user_days
	WHERE lang = ? AND day >= ?
	GROUP BY user_id
)
SELECT
	COUNT(*) AS listeners,
	COALESCE(SUM(CASE WHEN EXISTS (
		SELECT 1 FROM listen_user_days AS later
		WHERE later.user_id = firsts.user_id
			AND later.lang = ?
			AND later.day > firsts.first_day
			AND later.day <= date(firsts.first_day, '+7 days')
	) THEN 1 ELSE 0 END), 0) AS returned
FROM firsts`;

export function returnSharePlan(lang: string, startDay: string): SqlPlan {
	return { sql: returnShareSql, params: [lang, startDay, lang] };
}

export async function returnShare(
	read: MetricRead,
	lang: string,
	startDay: string,
): Promise<{ listeners: number; returned: number; share: number | null }> {
	const row = await readOne(read, returnSharePlan(lang, startDay), returnRowSchema);
	return { ...row, share: row.listeners > 0 ? row.returned / row.listeners : null };
}

// ---------------------------------------------------------------------------
// Payback (design decision 8)
// ---------------------------------------------------------------------------

const paybackCostSql = `SELECT COALESCE(SUM(a.cost_micros_usd), 0) AS "costMicros"
FROM audio_assets AS a
JOIN chapter_i18n AS ci ON ci.id = a.chapter_i18n_id
WHERE ci.lang = ?`;

export function paybackCostPlan(lang: string): SqlPlan {
	return { sql: paybackCostSql, params: [lang] };
}

const paybackRevenueSql = `SELECT COALESCE(SUM(net_micros), 0) AS "netMicros", COUNT(*) AS months
FROM language_revenue
WHERE lang = ?`;

export function paybackRevenuePlan(lang: string): SqlPlan {
	return { sql: paybackRevenueSql, params: [lang] };
}

export type LanguagePayback = {
	costMicros: number;
	revenueMicros: number;
	/** Months with a recorded revenue row; 0 means "no revenue recorded yet". */
	months: number;
	/** Cumulative net minus cumulative cost — null while nothing is recorded. */
	netMicros: number | null;
};

export async function languagePayback(read: MetricRead, lang: string): Promise<LanguagePayback> {
	const cost = await readOne(read, paybackCostPlan(lang), costRowSchema);
	const revenue = await readOne(read, paybackRevenuePlan(lang), revenueRowSchema);
	return {
		costMicros: cost.costMicros,
		revenueMicros: revenue.netMicros,
		months: revenue.months,
		netMicros: revenue.months > 0 ? revenue.netMicros - cost.costMicros : null,
	};
}

// ---------------------------------------------------------------------------
// Voice sample plays (add-voice-sample task 3.3) — OUTSIDE the gates
//
// Read from `voice_sample_days`, a table no gate query above touches. These
// numbers are context printed below the gate block, never a gate input.
// ---------------------------------------------------------------------------

const samplePlaysSql = `SELECT
	COALESCE(SUM(starts), 0) AS starts,
	COALESCE(SUM(completions), 0) AS completions
FROM voice_sample_days
WHERE lang = ? AND day >= ?`;

export function samplePlaysPlan(lang: string, startDay: string): SqlPlan {
	return { sql: samplePlaysSql, params: [lang, startDay] };
}

export async function samplePlays(
	read: MetricRead,
	lang: string,
	startDay: string,
): Promise<{ starts: number; completions: number }> {
	return readOne(read, samplePlaysPlan(lang, startDay), startsRowSchema);
}
