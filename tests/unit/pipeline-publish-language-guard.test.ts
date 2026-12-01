import { describe, expect, it } from "vitest";
import type { PipelineIo } from "../../pipeline/context";
import { createManifest } from "../../pipeline/io/manifest";
import { runPublish } from "../../pipeline/steps/publish";

// A language that is not an ENABLED site language cannot build its public
// addresses (sectionPath has no section words for it), so publishing it
// would crash mid-write — after the status updates, before the audio
// placement. The enablement precondition refuses BEFORE any work, naming
// the site change that unblocks it (found on the German title,
// 2026-12-01).
describe("publish site-language gate", () => {
	it("refuses a disabled language before touching io", async () => {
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
		// "et" is the standing disabled case: Estonian is excluded from
		// Fabaluna entirely (the brand rule), so it can never be enabled.
		await expect(
			runPublish(io, manifest, {
				lang: "et",
				editedBy: null,
				approvedBy: null,
				allowOutOfRange: false,
				dryRun: false,
			}),
		).rejects.toThrow(/not an enabled site language/);
	});
});
