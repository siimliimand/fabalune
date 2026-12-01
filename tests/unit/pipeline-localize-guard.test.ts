import { describe, expect, it } from "vitest";
import type { PipelineIo } from "../../pipeline/context";
import { createManifest } from "../../pipeline/io/manifest";
import { runLocalize, TARGET_LANG_NAMES } from "../../pipeline/steps/localize";

// The brand rule (AGENTS.md): Fabaluna excludes Estonian — unejutumaa.ee
// keeps it. The localize step refuses any target language outside
// TARGET_LANG_NAMES before doing any work, so an `--lang et` run can never
// burn an LLM request or write draft rows the site could not serve anyway
// (ENABLED_LANGUAGES gates the site side; this gates the pipeline side).
describe("localize target-language gate", () => {
	it("refuses a language outside the allowlist (et) on both paths, before touching io", async () => {
		const io = new Proxy({} as PipelineIo, {
			get(_target, prop) {
				throw new Error(
					`io.${String(prop)} touched — the language gate must refuse before any work`,
				);
			},
		});
		const manifest = createManifest({
			storySlug: "guard-story",
			lang: "en",
			originLang: "en",
			storyType: "tale",
			chapterNumbers: [1],
		});
		await expect(runLocalize(io, manifest, { lang: "et", apply: false })).rejects.toThrow(
			/unsupported target language "et"/,
		);
		await expect(runLocalize(io, manifest, { lang: "et", apply: true })).rejects.toThrow(
			/unsupported target language "et"/,
		);
	});

	it("keeps Estonian out of the advertised target names", () => {
		expect("et" in TARGET_LANG_NAMES).toBe(false);
	});
});
