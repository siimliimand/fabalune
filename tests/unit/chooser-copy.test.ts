import { describe, expect, it } from "vitest";
import { ENABLED_LANGUAGES } from "../../src/lib/languages";
import de from "../../src/messages/de.json";
import en from "../../src/messages/en.json";

// The root chooser reads each enabled language's own `chooser.rowLead`, so
// enabling a language without that copy must fail here, not in production.
const CATALOGS = { en, de } as Record<
	string,
	{ chooser?: { rowLead?: string; continueIn?: string } }
>;

describe("language chooser copy", () => {
	for (const lang of ENABLED_LANGUAGES) {
		it(`${lang} ships a non-empty chooser.rowLead`, () => {
			const lead = CATALOGS[lang]?.chooser?.rowLead;
			expect(typeof lead).toBe("string");
			expect(lead?.trim().length).toBeGreaterThan(0);
		});
		it(`${lang} ships a non-empty chooser.continueIn`, () => {
			const line = CATALOGS[lang]?.chooser?.continueIn;
			expect(typeof line).toBe("string");
			expect(line?.trim().length).toBeGreaterThan(0);
		});
	}
});
