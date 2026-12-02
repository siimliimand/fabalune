import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Bedtime guard (fix-site-review-findings 4.2): the pages use Tailwind's
 * fixed colour utilities and bedtime re-maps each one in globals.css. A
 * utility used in src/ without a `[data-bedtime="on"]` rule would stay
 * near-white at night — this fails on it.
 */
const UTILITY =
	/(?<![\w-])((?:hover:|focus:)?(?:text|bg|border)-(?:neutral|green|amber|red)-\d{2,3}|(?:hover:)?(?:text|bg|border)-white)(?![\w-/])/g;

// Utilities that are deliberately not re-mapped (documented why).
const ALLOWED_UNMAPPED = new Set<string>([
	// White surfaces are the page's own background in light mode only; in
	// bedtime the scope background is applied to the container.
	"bg-white",
]);

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			walk(path, out);
		} else if (/\.(tsx|ts)$/.test(name)) {
			out.push(path);
		}
	}
	return out;
}

describe("bedtime colour remap", () => {
	const css = readFileSync("src/app/globals.css", "utf8");
	const used = new Set<string>();
	for (const file of walk("src")) {
		const text = readFileSync(file, "utf8");
		for (const match of text.matchAll(UTILITY)) {
			if (match[1]) {
				used.add(match[1]);
			}
		}
	}

	it("has a [data-bedtime] rule for every colour utility in use", () => {
		const missing: string[] = [];
		for (const utility of used) {
			if (ALLOWED_UNMAPPED.has(utility)) {
				continue;
			}
			const escaped = utility.replace(":", "\\:");
			const rule = utility.startsWith("hover:") ? `.${escaped}:hover` : `.${escaped}`;
			if (!css.includes(`[data-bedtime="on"] .bedtime-scope ${rule}`)) {
				missing.push(utility);
			}
		}
		expect(missing.sort()).toEqual([]);
	});
});
