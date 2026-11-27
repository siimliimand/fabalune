// Pronunciation dictionaries (audio-narration "Pronunciation list"): one
// dictionary per language, uploaded from a PLS file, stored under
// pipeline/dictionaries/<lang>.json in the private bucket. The voice step
// loads it for EVERY generation in that language (≤ 3 dictionaries per
// request is the documented limit; one per language here).

import { z } from "zod";
import type { PipelineIo } from "../context";
import { getElevenlabs } from "../context";

const locatorSchema = z.object({
	pronunciationDictionaryId: z.string(),
	versionId: z.string(),
});
export type DictionaryLocator = z.infer<typeof locatorSchema>;

/** Upload a PLS file and record the locator for the language. */
export async function uploadDictionary(
	io: PipelineIo,
	params: {
		lang: string;
		name: string;
		plsContents: string;
	},
): Promise<DictionaryLocator> {
	const provider = getElevenlabs(io);
	const response = await provider.uploadDictionary({
		name: params.name,
		plsContents: params.plsContents,
	});
	if (!response.id || !response.versionId) {
		throw new Error("elevenlabs: dictionary upload returned no id/version");
	}
	const locator: DictionaryLocator = {
		pronunciationDictionaryId: response.id,
		versionId: response.versionId,
	};
	await io.state.write(
		`pipeline/dictionaries/${params.lang}.json`,
		JSON.stringify(locator, null, "\t"),
	);
	return locator;
}
