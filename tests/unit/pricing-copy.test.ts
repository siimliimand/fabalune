import { describe, expect, it } from "vitest";
import de from "../../src/messages/de.json";
import en from "../../src/messages/en.json";

describe("pricing copy (billing spec: displayed prices match the checkout)", () => {
	it("pins the English plan prices to the decided €24/year and €2.99/month", () => {
		expect(en.pricing.yearly.price).toBe("€24");
		expect(en.pricing.monthly.price).toBe("€2.99");
	});

	it("pins the German plan prices to the same amounts", () => {
		expect(de.pricing.yearly.price).toBe("24 €");
		expect(de.pricing.monthly.price).toBe("2,99 €");
	});

	it("has the same keys in en and de", () => {
		const keys = (value: unknown, prefix = ""): string[] =>
			Array.isArray(value)
				? [`${prefix}[${value.length}]`]
				: value && typeof value === "object"
					? Object.entries(value).flatMap(([k, v]) => keys(v, `${prefix}${k}.`))
					: [prefix];
		expect(keys(de.pricing)).toEqual(keys(en.pricing));
	});
});
