/**
 * Voice-sample reads (add-voice-sample task 1.3). The one query the home
 * page needs: the language's live sample with its source tale's title in
 * that language, or null when none is live — the control does not render
 * at all (content-catalog "No live sample"). The live row exists at most
 * once per language (the partial unique index), so this never lists.
 *
 * The join traces the excerpt's provenance: voice sample → audio asset →
 * chapter language version → chapter → story → the story's version in the
 * SAMPLE's language. Every sample is cut from an approved narration of a
 * published version (the pipeline's refusal gate), so the title is always
 * resolvable; a mis-pointed row simply yields null rather than a broken
 * line on the page.
 *
 * Relative imports only: this module runs in the Workers-runtime vitest
 * project (see the note in src/db/queries/content.ts).
 */

import { and, eq } from "drizzle-orm";
import type { Db } from "../client";
import {
	audioAssets,
	chapterI18n,
	chapters,
	storyI18n,
	type VoiceSample,
	voiceSamples,
} from "../schema";
import type { VoiceSampleStatus } from "../schema/vocabulary";

/** The status the home page serves (vocabulary.ts). */
const LIVE = "live" satisfies VoiceSampleStatus;

/** The live sample as the home page renders it — the D1 row plus the tale's title. */
export type LiveVoiceSample = {
	sample: VoiceSample;
	/** The source tale's title in the sample's language. */
	title: string;
};

/**
 * The language's live voice sample with its source tale's title, or null.
 * The public URL is composed from `PUBLIC_AUDIO_BASE_URL` at render time
 * (publicAudioUrl in src/lib/audio/r2-key.ts) — this stays a database
 * read, the same seam as every other query here.
 */
export async function liveVoiceSample(db: Db, lang: string): Promise<LiveVoiceSample | null> {
	const rows = await db
		.select({ sample: voiceSamples, title: storyI18n.title })
		.from(voiceSamples)
		.innerJoin(audioAssets, eq(audioAssets.id, voiceSamples.sourceAudioAssetId))
		.innerJoin(chapterI18n, eq(chapterI18n.id, audioAssets.chapterI18nId))
		.innerJoin(chapters, eq(chapters.id, chapterI18n.chapterId))
		.innerJoin(
			storyI18n,
			and(eq(storyI18n.storyId, chapters.storyId), eq(storyI18n.lang, voiceSamples.lang)),
		)
		.where(and(eq(voiceSamples.lang, lang), eq(voiceSamples.status, LIVE)))
		.limit(1);
	const row = rows[0];
	if (!row) {
		return null;
	}
	return { sample: row.sample, title: row.title };
}
