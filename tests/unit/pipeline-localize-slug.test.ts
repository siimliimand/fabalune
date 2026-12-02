import { describe, expect, it } from "vitest";
import { localizedSlug, slugifyTitle } from "../../pipeline/steps/localize";

describe("localized slugs", () => {
	it("transliterates German titles", () => {
		expect(slugifyTitle("Hänsel und Gretel")).toBe("haensel-und-gretel");
		expect(slugifyTitle("Schneeweißchen und Rosenrot")).toBe("schneeweisschen-und-rosenrot");
		expect(slugifyTitle("Der Froschkönig")).toBe("der-froschkoenig");
		expect(slugifyTitle("Frau Holle")).toBe("frau-holle");
	});

	it("drops other diacritics to the base letter", () => {
		expect(slugifyTitle("Le Petit Chaperon rouge, café")).toBe("le-petit-chaperon-rouge-cafe");
	});

	it("prefers the model's slug, normalized, and falls back to the title", () => {
		expect(localizedSlug("Aschenputtel", "ignored")).toBe("aschenputtel");
		expect(localizedSlug(undefined, "Rotkäppchen")).toBe("rotkaeppchen");
		expect(localizedSlug("  ", "Schneewittchen")).toBe("schneewittchen");
	});

	it("rejects a title that yields no slug", () => {
		expect(() => localizedSlug(undefined, "!!!")).toThrow(/invalid slug/);
	});
});
