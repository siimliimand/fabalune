import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import {
	applyBedtimeFromDevice,
	BEDTIME_ATTRIBUTE,
	BEDTIME_BOOTSTRAP_SCRIPT,
	BEDTIME_ON,
	EVENING_START_HOUR,
	MORNING_END_HOUR,
	resolveBedtime,
	setBedtime,
	THEME_COLOR_BEDTIME,
	THEME_COLOR_DAYLIGHT,
	THEME_COLOR_META_ID,
} from "../../src/lib/player/bedtime";

/** Run the generated bootstrap in a sandbox with a stored value and a fixed hour. */
function runBootstrap(
	stored: string | null,
	hour: number,
	storageThrows = false,
	prefersDark: boolean | "throws" = false,
): boolean {
	return runBootstrapFull(stored, hour, storageThrows, prefersDark).bedtime;
}

/** Same, also reporting the theme-color meta's final content. */
function runBootstrapFull(
	stored: string | null,
	hour: number,
	storageThrows = false,
	prefersDark: boolean | "throws" = false,
): { bedtime: boolean; themeColor: string } {
	const attributes = new Map<string, string>();
	const meta = { content: THEME_COLOR_DAYLIGHT };
	const RealDate = Date;
	class FixedDate extends RealDate {
		getHours() {
			return hour;
		}
	}
	runInNewContext(BEDTIME_BOOTSTRAP_SCRIPT, {
		Date: FixedDate,
		matchMedia: () => {
			if (prefersDark === "throws") {
				throw new Error("unsupported");
			}
			return { matches: prefersDark };
		},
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
			getElementById: (id: string) =>
				id === THEME_COLOR_META_ID
					? {
							setAttribute: (_: string, value: string) => {
								meta.content = value;
							},
						}
					: null,
		},
	});
	return { bedtime: attributes.get(BEDTIME_ATTRIBUTE) === BEDTIME_ON, themeColor: meta.content };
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

	it("a dark device opens in bedtime mode at any hour without a choice", () => {
		for (let hour = 0; hour < 24; hour++) {
			expect(resolveBedtime(null, hour, true)).toBe(true);
		}
	});

	it("an explicit daylight choice wins on a dark device", () => {
		expect(resolveBedtime("off", 14, true)).toBe(false);
		expect(resolveBedtime("off", 22, true)).toBe(false);
		expect(resolveBedtime("on", 14, false)).toBe(true);
	});

	it("treats junk like no choice", () => {
		expect(resolveBedtime("yes", 21)).toBe(true);
		expect(resolveBedtime("yes", 12)).toBe(false);
	});
});

describe("BEDTIME_BOOTSTRAP_SCRIPT matches resolveBedtime", () => {
	it("agrees over stored × hour × appearance", () => {
		for (const stored of ["on", "off", null, "junk"]) {
			for (const dark of [false, true]) {
				for (let hour = 0; hour < 24; hour++) {
					expect(runBootstrap(stored, hour, false, dark), `${stored}@${hour} dark=${dark}`).toBe(
						resolveBedtime(stored, hour, dark),
					);
				}
			}
		}
	});

	it("treats an unsupported matchMedia as a light device", () => {
		expect(runBootstrap(null, 14, false, "throws")).toBe(false);
		expect(runBootstrap(null, 21, false, "throws")).toBe(true);
	});

	it("falls back to the clock when storage throws", () => {
		expect(runBootstrap(null, 21, true)).toBe(true);
		expect(runBootstrap(null, 12, true)).toBe(false);
	});
});

describe("browser-interface colour follows bedtime (fix-design-review-findings 3.1)", () => {
	it("the bootstrap sets the bedtime colour exactly when it turns bedtime on", () => {
		for (const stored of ["on", "off", null]) {
			for (let hour = 0; hour < 24; hour++) {
				const { bedtime, themeColor } = runBootstrapFull(stored, hour);
				expect(themeColor, `${stored}@${hour}`).toBe(
					bedtime ? THEME_COLOR_BEDTIME : THEME_COLOR_DAYLIGHT,
				);
			}
		}
	});

	it("is a bedtime background, not white", () => {
		expect(THEME_COLOR_BEDTIME).toBe("#14110d");
		expect(THEME_COLOR_DAYLIGHT).toBe("#ffffff");
	});

	it("setBedtime switches the meta both ways", () => {
		const attrs = new Map<string, string>();
		let content = THEME_COLOR_DAYLIGHT;
		const doc = {
			documentElement: {
				setAttribute: (n: string, v: string) => attrs.set(n, v),
				removeAttribute: (n: string) => attrs.delete(n),
			},
			getElementById: () => ({
				setAttribute: (_: string, v: string) => {
					content = v;
				},
			}),
		} as unknown as Document;
		setBedtime(true, doc);
		expect(content).toBe(THEME_COLOR_BEDTIME);
		setBedtime(false, doc);
		expect(content).toBe(THEME_COLOR_DAYLIGHT);
	});
});

describe("applyBedtimeFromDevice (client fallback for error shells)", () => {
	function run(stored: string | null, hour: number, dark: boolean) {
		const attrs = new Map<string, string>();
		let content = THEME_COLOR_DAYLIGHT;
		const doc = {
			documentElement: {
				getAttribute: (n: string) => attrs.get(n) ?? null,
				setAttribute: (n: string, v: string) => attrs.set(n, v),
				removeAttribute: (n: string) => attrs.delete(n),
			},
			getElementById: () => ({
				setAttribute: (_: string, v: string) => {
					content = v;
				},
			}),
		} as unknown as Document;
		vi.stubGlobal("localStorage", { getItem: () => stored });
		vi.stubGlobal("matchMedia", () => ({ matches: dark }));
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 11, 2, hour, 0, 0));
		applyBedtimeFromDevice(doc);
		vi.useRealTimers();
		vi.unstubAllGlobals();
		return { on: attrs.get(BEDTIME_ATTRIBUTE) === BEDTIME_ON, content };
	}

	it("agrees with resolveBedtime and moves the theme colour with it", () => {
		for (const stored of ["on", "off", null]) {
			for (const dark of [false, true]) {
				for (const hour of [3, 12, 21]) {
					const { on, content } = run(stored, hour, dark);
					expect(on, `${stored}@${hour} dark=${dark}`).toBe(resolveBedtime(stored, hour, dark));
					expect(content).toBe(on ? THEME_COLOR_BEDTIME : THEME_COLOR_DAYLIGHT);
				}
			}
		}
	});
});

describe("theme-colour tag is created where a page has none (global 404 document)", () => {
	it("the bootstrap appends one with the bedtime colour", () => {
		const attrs = new Map<string, string>();
		const appended: Array<Record<string, string>> = [];
		runInNewContext(BEDTIME_BOOTSTRAP_SCRIPT, {
			Date,
			matchMedia: () => ({ matches: false }),
			localStorage: { getItem: () => "on" },
			document: {
				documentElement: { setAttribute: (n: string, v: string) => attrs.set(n, v) },
				getElementById: () => null,
				createElement: () => {
					const tag: Record<string, unknown> = {};
					tag.setAttribute = (n: string, v: string) => {
						tag[n] = v;
					};
					return tag;
				},
				head: { appendChild: (tag: Record<string, string>) => appended.push(tag) },
			},
		});
		expect(appended).toHaveLength(1);
		expect(appended[0]?.id).toBe(THEME_COLOR_META_ID);
		expect(appended[0]?.name).toBe("theme-color");
		expect(appended[0]?.content).toBe(THEME_COLOR_BEDTIME);
	});

	it("adds nothing in daylight", () => {
		const appended: unknown[] = [];
		runInNewContext(BEDTIME_BOOTSTRAP_SCRIPT, {
			Date,
			matchMedia: () => ({ matches: false }),
			localStorage: { getItem: () => "off" },
			document: {
				documentElement: { setAttribute: () => undefined },
				getElementById: () => null,
				createElement: () => ({}),
				head: { appendChild: (tag: unknown) => appended.push(tag) },
			},
		});
		expect(appended).toHaveLength(0);
	});
});
