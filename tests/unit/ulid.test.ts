import { describe, expect, it } from "vitest";
import { newUlid } from "../../src/lib/ulid";

/** The Crockford base32 alphabet (no I, L, O, U), as used by the module. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Decodes the leading 10 characters (the timestamp part) back to milliseconds. */
function decodeTimestamp(id: string): number {
	let value = 0;
	for (let i = 0; i < 10; i++) {
		value = value * 32 + ALPHABET.indexOf(id[i]);
	}
	return value;
}

describe("newUlid — format", () => {
	it("is 26 characters long", () => {
		expect(newUlid(1_700_000_000_000)).toHaveLength(26);
		expect(newUlid()).toHaveLength(26);
	});

	it("uses only the Crockford base32 alphabet — never I, L, O or U", () => {
		for (let i = 0; i < 500; i++) {
			const id = newUlid(1_000_000 + i);
			for (const char of id) {
				expect(ALPHABET, `character ${char} of ${id}`).toContain(char);
			}
			expect(id).not.toMatch(/[ILOU]/);
		}
	});

	it("encodes the given timestamp in the leading 10 characters", () => {
		for (const ms of [0, 1, 1_700_000_000_000, 2 ** 47, Date.parse("2026-11-27T00:00:00Z")]) {
			expect(decodeTimestamp(newUlid(ms))).toBe(ms);
		}
	});

	it("defaults to the current time", () => {
		const before = Date.now();
		const id = newUlid();
		const after = Date.now();
		const decoded = decodeTimestamp(id);
		expect(decoded).toBeGreaterThanOrEqual(before);
		expect(decoded).toBeLessThanOrEqual(after);
	});
});

describe("newUlid — uniqueness", () => {
	it("never repeats within one millisecond (80 random bits)", () => {
		const count = 5000;
		const fixed = 1_700_000_000_123;
		const ids = new Set<string>();
		for (let i = 0; i < count; i++) {
			ids.add(newUlid(fixed));
		}
		expect(ids.size).toBe(count);
	});

	it("differs across calls at different timestamps too", () => {
		const ids = new Set<string>();
		for (let i = 0; i < 1000; i++) {
			ids.add(newUlid(1_700_000_000_000 + i));
		}
		expect(ids.size).toBe(1000);
	});
});
