import { describe, expect, it } from "vitest";
import { DAY_MS, RECOMPUTE_DAYS, RETENTION_DAYS } from "../../src/lib/analytics/constants";
import { buildRollupPlans, startOfUtcDay, utcDay } from "../../src/lib/analytics/rollup";

// A fixed moment well inside a day: 2026-06-10T15:30:00Z.
const NOW = Date.parse("2026-06-10T15:30:00Z");

describe("listening-analytics constants", () => {
	it("pins the retention and recompute windows", () => {
		// The contract's numbers: raw events expire after 35 days; the nightly
		// recompute covers 3 UTC days (today + the two before).
		expect(RETENTION_DAYS).toBe(35);
		expect(RECOMPUTE_DAYS).toBe(3);
		expect(DAY_MS).toBe(86_400_000);
	});
});

describe("utc day helpers", () => {
	it("startOfUtcDay floors to midnight UTC", () => {
		expect(startOfUtcDay(NOW)).toBe(Date.parse("2026-06-10T00:00:00Z"));
		// Already at midnight: unchanged.
		expect(startOfUtcDay(Date.parse("2026-06-10T00:00:00Z"))).toBe(
			Date.parse("2026-06-10T00:00:00Z"),
		);
	});

	it("utcDay formats the UTC calendar day", () => {
		expect(utcDay(NOW)).toBe("2026-06-10");
		// Just before/after midnight lands on the right side.
		expect(utcDay(Date.parse("2026-06-10T23:59:59Z"))).toBe("2026-06-10");
		expect(utcDay(Date.parse("2026-06-11T00:00:01Z"))).toBe("2026-06-11");
	});
});

describe("buildRollupPlans", () => {
	it("builds exactly the three statements in execution order", () => {
		const plans = buildRollupPlans(NOW);
		expect(plans.statements).toEqual([
			plans.recomputeDays,
			plans.refreshUserDays,
			plans.deleteExpired,
		]);
	});

	it("windows the recompute at midnight of RECOMPUTE_DAYS ago (inclusive)", () => {
		const plans = buildRollupPlans(NOW);
		const expectedWindow = Date.parse("2026-06-08T00:00:00Z");
		expect(plans.recomputeDays.params).toEqual([expectedWindow]);
		expect(plans.refreshUserDays.params).toEqual([expectedWindow]);
		// The WHERE uses the indexed receive-time column.
		expect(plans.recomputeDays.sql).toContain("WHERE e.at >= ?");
	});

	it("cuts retention at now minus RETENTION_DAYS", () => {
		const plans = buildRollupPlans(NOW);
		expect(plans.deleteExpired.params).toEqual([NOW - 35 * DAY_MS]);
		expect(plans.deleteExpired.sql).toBe("DELETE FROM listen_events WHERE at < ?");
	});

	it("recomputes rollups through the validating join chain (spoofed ids drop)", () => {
		const { sql } = buildRollupPlans(NOW).recomputeDays;
		// The inner joins ARE the join-validation: a listen_events row whose
		// chapter_i18n_id does not resolve to a chapter and story cannot
		// produce a rollup row.
		expect(sql).toContain("INSERT INTO listen_rollups");
		expect(sql).toContain("JOIN chapter_i18n AS ci ON ci.id = e.chapter_i18n_id");
		expect(sql).toContain("JOIN chapters AS c ON c.id = ci.chapter_id");
		expect(sql).toContain("JOIN stories AS s ON s.id = c.story_id");
		// Day-bucketed from server receive time; upserted on the primary key
		// so a re-run converges instead of adding.
		expect(sql).toContain("date(e.at / 1000, 'unixepoch')");
		expect(sql).toContain("ON CONFLICT(day, chapter_i18n_id) DO UPDATE SET");
		// Counters: the event vocabulary maps onto the rollup columns.
		expect(sql).toContain("WHEN e.type = 'started'");
		expect(sql).toContain("WHEN e.type = 'completed'");
		expect(sql).toContain("SUM(e.seconds)");
		expect(sql).toContain("WHEN e.type = 'paywall_view'");
		expect(sql).toContain("WHEN e.type = 'checkout_started'");
	});

	it("refreshes user-days for signed-in rows only", () => {
		const { sql } = buildRollupPlans(NOW).refreshUserDays;
		expect(sql).toContain("INSERT INTO listen_user_days");
		expect(sql).toContain("WHERE e.user_id IS NOT NULL AND e.at >= ?");
		expect(sql).toContain("ON CONFLICT(day, user_id, lang) DO UPDATE SET");
		// Language comes from the joined chapter version, not from the event.
		expect(sql).toContain("ci.lang");
	});
});
