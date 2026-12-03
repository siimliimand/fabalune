import { describe, expect, it } from "vitest";
import { DEFAULT_LANG, ENABLED_LANGUAGES } from "../../src/lib/languages";
import de from "../../src/messages/de.json";
import en from "../../src/messages/en.json";

// The root chooser, the "how a story is made" section and the editorial
// policy page read these keys (refine-chooser-front-door task 5.1), so
// enabling a language without its copy must fail here, not in production.
const CATALOGS = { en, de } as Record<
	string,
	{
		chooser?: {
			rowLead?: string;
			continueIn?: string;
			illustrationAlt?: string;
			statement?: string;
		};
		howMade?: {
			title?: string;
			original?: { name?: string; text?: string };
			retold?: { name?: string; text?: string };
			reviewed?: { name?: string; text?: string };
			narrated?: { name?: string; text?: string };
			exampleTitle?: string;
			exampleOriginal?: string;
			exampleOurs?: string;
			link?: string;
		};
		editorialPolicy?: { paragraphs?: unknown };
	}
>;

const STEPS = ["original", "retold", "reviewed", "narrated"] as const;

function nonEmpty(value: unknown): value is string {
	return typeof value === "string" && value.trim().length > 0;
}

describe("language chooser copy", () => {
	for (const lang of ENABLED_LANGUAGES) {
		it(`${lang} ships a non-empty chooser.rowLead`, () => {
			const lead = CATALOGS[lang]?.chooser?.rowLead;
			expect(nonEmpty(lead), `chooser.rowLead for ${lang}`).toBe(true);
		});
		it(`${lang} ships a non-empty chooser.continueIn`, () => {
			const line = CATALOGS[lang]?.chooser?.continueIn;
			expect(nonEmpty(line), `chooser.continueIn for ${lang}`).toBe(true);
		});
		it(`${lang} ships a non-empty chooser.illustrationAlt`, () => {
			const alt = CATALOGS[lang]?.chooser?.illustrationAlt;
			expect(nonEmpty(alt), `chooser.illustrationAlt for ${lang}`).toBe(true);
		});
		it(`${lang} ships the how-made section: title, four steps, example, link`, () => {
			const howMade = CATALOGS[lang]?.howMade;
			expect(nonEmpty(howMade?.title), `howMade.title for ${lang}`).toBe(true);
			for (const step of STEPS) {
				expect(nonEmpty(howMade?.[step]?.name), `howMade.${step}.name for ${lang}`).toBe(true);
				expect(nonEmpty(howMade?.[step]?.text), `howMade.${step}.text for ${lang}`).toBe(true);
			}
			expect(nonEmpty(howMade?.exampleTitle), `howMade.exampleTitle for ${lang}`).toBe(true);
			expect(nonEmpty(howMade?.exampleOriginal), `howMade.exampleOriginal for ${lang}`).toBe(true);
			expect(nonEmpty(howMade?.exampleOurs), `howMade.exampleOurs for ${lang}`).toBe(true);
			expect(nonEmpty(howMade?.link), `howMade.link for ${lang}`).toBe(true);
		});
		it(`${lang} ships the retelling-rules paragraph in the editorial policy`, () => {
			const paragraphs = CATALOGS[lang]?.editorialPolicy?.paragraphs;
			expect(Array.isArray(paragraphs), `editorialPolicy.paragraphs for ${lang}`).toBe(true);
			expect((paragraphs as string[]).length).toBeGreaterThanOrEqual(3);
			expect(nonEmpty((paragraphs as string[])[2]), `the third policy paragraph for ${lang}`).toBe(
				true,
			);
		});
	}
});

describe("default language copy", () => {
	it(`${DEFAULT_LANG} ships the one-sentence chooser statement`, () => {
		expect(nonEmpty(CATALOGS[DEFAULT_LANG]?.chooser?.statement)).toBe(true);
	});
});
