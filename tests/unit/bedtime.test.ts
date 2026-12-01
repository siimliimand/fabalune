import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
	BEDTIME_ATTRIBUTE,
	BEDTIME_BOOTSTRAP_SCRIPT,
	BEDTIME_ON,
	EVENING_START_HOUR,
	MORNING_END_HOUR,
	resolveBedtime,
} from "../../src/lib/player/bedtime";

/** Run the generated bootstrap in a sandbox with a stored value and a fixed hour. */
function runBootstrap(stored: string | null, hour: number, storageThrows = false): boolean {
	const attributes = new Map<string, string>();
	const RealDate = Date;
	class FixedDate extends RealDate {
		getHours() {
			return hour;
		}
	}
	runInNewContext(BEDTIME_BOOTSTRAP_SCRIPT, {
		Date: FixedDate,
		localStorage: {
			getItem: () => {
				if (storageThrows) {
					throw new Error("denied");
				}
				return stored;
			},
		},
		document: {
			documentElement: {
				setAttribute: (name: string, value: string) => attributes.set(name, value),
			},
		},
	});
	return attributes.get(BEDTIME_ATTRIBUTE) === BEDTIME_ON;
}

describe("resolveBedtime (refine-bedtime-ritual task 1.1)", () => {
	it("explicit choices win at every hour", () => {
		for (let hour = 0; hour < 24; hour++) {
			expect(resolveBedtime("on", hour)).toBe(true);
			expect(resolveBedtime("off", hour)).toBe(false);
		}
	});

	it("without a choice follows the 19:00–06:00 evening window", () => {
		expect(EVENING_START_HOUR).toBe(19);
		expect(MORNING_END_HOUR).toBe(6);
		expect(resolveBedtime(null, 18)).toBe(false);
		expect(resolveBedtime(null, 19)).toBe(true);
		expect(resolveBedtime(null, 23)).toBe(true);
		expect(resolveBedtime(null, 0)).toBe(true);
		expect(resolveBedtime(null, 5)).toBe(true);
		expect(resolveBedtime(null, 6)).toBe(false);
		expect(resolveBedtime(null, 14)).toBe(false);
	});

	it("treats junk like no choice", () => {
		expect(resolveBedtime("yes", 21)).toBe(true);
		expect(resolveBedtime("yes", 12)).toBe(false);
	});
});

describe("BEDTIME_BOOTSTRAP_SCRIPT matches resolveBedtime", () => {
	it("agrees over stored × hour", () => {
		for (const stored of ["on", "off", null, "junk"]) {
			for (let hour = 0; hour < 24; hour++) {
				expect(runBootstrap(stored, hour), `${stored}@${hour}`).toBe(resolveBedtime(stored, hour));
			}
		}
	});

	it("falls back to the clock when storage throws", () => {
		expect(runBootstrap(null, 21, true)).toBe(true);
		expect(runBootstrap(null, 12, true)).toBe(false);
	});
});
