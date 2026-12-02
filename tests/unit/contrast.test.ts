import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Contrast guard for the bedtime remap table and the daylight pairs the
 * 2026-12-02 critique found below AA (accessibility spec "Text contrast",
 * "Non-text contrast"; fix-design-review-findings task 4.3). The table is read
 * straight from globals.css, so editing a colour there is checked here.
 */

const css = readFileSync("src/app/globals.css", "utf8");

function rgb(hex: string): [number, number, number] {
	const h = hex.replace("#", "");
	return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
function luminance(hex: string): number {
	const [r, g, b] = rgb(hex).map((v) => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
	return (hi + 0.05) / (lo + 0.05);
}

/** A bedtime remap value: `[data-bedtime="on"] .bedtime-scope <selector> { prop: #hex }`. */
function bedtime(selector: string, prop: "color" | "background" | "border-color"): string {
	const escaped = selector.replace(/[.\\:]/g, "\\$&");
	const m = new RegExp(
		`\\[data-bedtime="on"\\] \\.bedtime-scope ${escaped}\\s*\\{[^}]*?${prop}:\\s*(#[0-9a-f]{6})`,
		"i",
	).exec(css);
	if (!m?.[1]) {
		throw new Error(`no bedtime ${prop} for ${selector}`);
	}
	return m[1];
}

const BODY = "#14110d";
const surfaces = {
	body: BODY,
	card: bedtime(".bg-white", "background"),
	panel: bedtime(".bg-neutral-50", "background"),
	tonight: bedtime(".tonight-card", "background"),
};

describe("bedtime text contrast (>= 4.5:1)", () => {
	const neutral = [
		".text-neutral-900",
		".text-neutral-700",
		".text-neutral-600",
		".text-neutral-500",
		".text-neutral-400",
	];
	for (const sel of neutral) {
		for (const [name, bg] of Object.entries(surfaces)) {
			it(`${sel} on ${name}`, () => {
				expect(ratio(bedtime(sel, "color"), bg)).toBeGreaterThanOrEqual(4.5);
			});
		}
	}
	it("free / beta / error labels on their own surfaces", () => {
		expect(
			ratio(bedtime(".text-green-900", "color"), bedtime(".bg-green-100", "background")),
		).toBeGreaterThanOrEqual(4.5);
		expect(
			ratio(bedtime(".text-amber-800", "color"), bedtime(".bg-amber-100", "background")),
		).toBeGreaterThanOrEqual(4.5);
		expect(
			ratio(bedtime(".text-amber-900", "color"), bedtime(".bg-amber-100", "background")),
		).toBeGreaterThanOrEqual(4.5);
		expect(ratio(bedtime(".text-red-700", "color"), BODY)).toBeGreaterThanOrEqual(4.5);
	});
	it("button text on the dark button fill", () => {
		expect(
			ratio(bedtime(".text-white", "color"), bedtime(".bg-neutral-900", "background")),
		).toBeGreaterThanOrEqual(4.5);
	});
});

describe("bedtime control edges (>= 3:1)", () => {
	for (const sel of [".border-neutral-500", ".border-neutral-900"]) {
		for (const [name, bg] of Object.entries(surfaces)) {
			it(`${sel} on ${name}`, () => {
				expect(ratio(bedtime(sel, "border-color"), bg)).toBeGreaterThanOrEqual(3);
			});
		}
	}
});

describe("cover placeholder tile", () => {
	it("title (neutral-700) on the tile (neutral-200) is >= 4.5:1 in daylight and bedtime", () => {
		expect(ratio("#404040", "#e5e5e5")).toBeGreaterThanOrEqual(4.5);
		expect(
			ratio(bedtime(".text-neutral-700", "color"), bedtime(".bg-neutral-200", "background")),
		).toBeGreaterThanOrEqual(4.5);
	});
});

describe("daylight pairs", () => {
	it("idle favorite heart (neutral-500) on white", () => {
		expect(ratio("#737373", "#ffffff")).toBeGreaterThanOrEqual(3);
	});
	it("card labels on Paper Warm use the Ink Muted tone", () => {
		expect(ratio("#525252", "#faf7ef")).toBeGreaterThanOrEqual(4.5);
		expect(css).toMatch(/\.tonight-card \.text-neutral-500\s*\{\s*color:\s*#525252/);
	});
	it("field edges (neutral-500) on white", () => {
		expect(ratio("#737373", "#ffffff")).toBeGreaterThanOrEqual(3);
	});
});

describe("no page-wide dimming layer", () => {
	it("bedtime does not use opacity on the content column", () => {
		expect(css).not.toMatch(/\.bedtime-scope\s*\{[^}]*opacity/);
	});
	it("images are dimmed in bedtime", () => {
		expect(css).toMatch(/\.bedtime-scope img\s*\{[^}]*filter:[^}]*brightness/);
	});
});
