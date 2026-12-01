/**
 * The publish gates (content-pipeline + editorial-format + audio-narration +
 * content-catalog), as one pure function over loaded facts (add-pipeline-cli
 * design decisions 8 and 12): a dry-run loads the same facts and evaluates
 * the same gates, writing nothing. Every refusal NAMES what is missing —
 * the baseline's scenario — and publish refuses a similarity-flagged
 * chapter outright: rewritten, not overridden.
 */

import type { StoryKind } from "./editorial";
import { checkAboutBlock, checkLength, checkRecap } from "./editorial";

export type PublishFacts = {
	storySlug: string;
	lang: string;
	/** The about block under consideration. */
	aboutMd: string | null;
	/** The named human editor of the about block (story_i18n.edited_by). */
	editedBy: string | null;
	/** The English master's editor — recorded BEFORE localization/audio run. */
	englishEditedBy: string | null;
	/** Active market restriction for this language (until epoch ms), if any. */
	restrictedUntil: number | null;
	nowMs: number;
	/** The source step recorded the PD provenance. */
	sourceRecorded: boolean;
	chapters: ReadonlyArray<{
		chapterNumber: number;
		text: string | null;
		similarityFlag: boolean;
		recap: string | null;
	}>;
	/** The story kind (tale vs book) decides the length range. */
	storyKind: StoryKind;
	/** The owner's recorded length override (manifest.overrides.length). */
	lengthOverride: boolean;
	/**
	 * The audio side: null → publish text only (the "Text before audio"
	 * requirement). Otherwise the sign-off state per chapter.
	 */
	audio: ReadonlyArray<{
		chapterNumber: number;
		qaPassed: boolean;
		/**
		 * The QA verdict was on different bytes than the current master (a
		 * re-master after QA, or a QA from before the content-digest binding).
		 */
		qaStale?: boolean;
		approvedBy: string | null;
	}> | null;
};

export type GateRefusal = {
	gate: string;
	detail: string;
};

/** All gates, evaluated in order; an empty list means publish may proceed. */
export function evaluatePublishGates(facts: PublishFacts): GateRefusal[] {
	const refusals: GateRefusal[] = [];

	// 1. Source recorded (content-pipeline: the ordered steps start with source).
	if (!facts.sourceRecorded) {
		refusals.push({
			gate: "source",
			detail: `no public-domain source recorded for ${facts.storySlug}`,
		});
	}

	// 2. Fresh retelling (content-catalog): a flagged chapter blocks outright.
	for (const chapter of facts.chapters) {
		if (chapter.similarityFlag) {
			refusals.push({
				gate: "similarity",
				detail: `chapter ${chapter.chapterNumber} is similarity-flagged — rewrite it (publish never overrides the flag)`,
			});
		}
	}

	// 3. The English master's editor before localization/audio run.
	if (facts.englishEditedBy === null || facts.englishEditedBy.trim() === "") {
		refusals.push({
			gate: "english-editor",
			detail:
				"the English master has no recorded editor (edited_by) — approve it with `retell --apply --edited-by <name>` before localization or audio",
		});
	}

	// 4. Per-market restrictions (content-catalog): refuse for the market.
	if (facts.restrictedUntil !== null && facts.restrictedUntil > facts.nowMs) {
		refusals.push({
			gate: "market-restriction",
			detail: `${facts.lang} is restricted until ${new Date(facts.restrictedUntil).toISOString()} (story_restrictions)`,
		});
	}

	// 5. The about block: present, in range (or overridden), with an editor.
	if (facts.aboutMd === null || facts.aboutMd.trim() === "") {
		refusals.push({
			gate: "about-block",
			detail: `no "about this tale" block for ${facts.lang} — editorial-format requires one`,
		});
	} else {
		const length = checkAboutBlock(facts.aboutMd);
		if (!length.ok && !facts.lengthOverride) {
			refusals.push({
				gate: "about-block",
				detail: `the about block is ${length.words} words (allowed ${length.range[0]}–${length.range[1]}) — shorten it or pass a recorded --allow-out-of-range override`,
			});
		}
		if (facts.editedBy === null || facts.editedBy.trim() === "") {
			refusals.push({
				gate: "about-block",
				detail: "the about block has no editor (edited_by) — publish with --edited-by <name>",
			});
		}
	}

	// 6. Chapter texts and their shape (editorial-format).
	for (const chapter of facts.chapters) {
		if (chapter.text === null || chapter.text.trim() === "") {
			refusals.push({
				gate: "chapter-text",
				detail: `chapter ${chapter.chapterNumber} has no text`,
			});
			continue;
		}
		const length = checkLength(facts.storyKind, chapter.text);
		if (!length.ok && !facts.lengthOverride) {
			refusals.push({
				gate: "chapter-length",
				detail: `chapter ${chapter.chapterNumber} is ${length.words} words (allowed ${length.range[0]}–${length.range[1]}) — or a recorded --allow-out-of-range override`,
			});
		}
		const recap = checkRecap(chapter.chapterNumber, chapter.recap);
		if (!recap.ok) {
			refusals.push({
				gate: "recap",
				detail: `episode ${chapter.chapterNumber} has no recap sentence (every episode after the first opens with one)`,
			});
		}
	}

	// 7. The audio sign-off, when publishing audio (audio-narration
	//    "Human sign-off"). QA failures also keep the episode out.
	if (facts.audio !== null) {
		for (const asset of facts.audio) {
			if (asset.qaStale) {
				refusals.push({
					gate: "audio-qa",
					detail: `chapter ${asset.chapterNumber}'s quality check does not match its current master (re-mastered after qa, or qa predates the digest binding) — re-run \`pnpm pipeline qa\``,
				});
			} else if (!asset.qaPassed) {
				refusals.push({
					gate: "audio-qa",
					detail: `chapter ${asset.chapterNumber} has not passed the automatic quality check — it cannot publish with audio`,
				});
			} else if (asset.approvedBy === null || asset.approvedBy.trim() === "") {
				refusals.push({
					gate: "audio-signoff",
					detail: `chapter ${asset.chapterNumber} has no recorded listener approval — publish with --approved-by <name> (or publish text-only)`,
				});
			}
		}
	}

	return refusals;
}
