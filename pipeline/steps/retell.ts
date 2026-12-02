// The `retell` step (task 2.2): the story bible via `prompts/retell.md`.
//
// Two modes:
// - generation (default): the LLM retells the stored source into a LOCAL
//   working draft (pipeline/work/<slug>/retell.<lang>.json, git-ignored) the
//   owner edits in their editor. Length flags are computed and recorded on
//   the draft — nothing is written to D1 yet.
// - --apply: the owner-edited draft is validated, the similarity gate
//   compares every chapter against the stored source artifact, and the text
//   lands in D1 (story_i18n, chapter_i18n) with similarity_flag/note and
//   est_minutes set. Applying the SAME text again is a no-op; changed text
//   bumps text_version (the schema's cache-keying rule).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { StoryKind } from "../../src/lib/pipeline/editorial";
import { checkLength, estimateMinutes } from "../../src/lib/pipeline/editorial";
import { priceLlmUsage } from "../../src/lib/pipeline/pricing";
import { checkSimilarity } from "../../src/lib/pipeline/similarity";
import type { PipelineIo } from "../context";
import { getLlmFor } from "../context";
import {
	ensureChapterIds,
	inputHash,
	type Manifest,
	setStepState,
	upsertItem,
	writeManifest,
} from "../io/manifest";
import { composeChapterText, writeRecaps } from "../io/recaps";
import { chatJson } from "../providers/llm";

/** The owner-editable draft shape. */
export type RetellDraft = {
	story: {
		title: string;
		summary: string;
		about_block: string;
		seo_title: string;
		seo_desc: string;
		/** Target-language address slug (localize drafts only; origin retells keep the story slug). */
		slug?: string;
	};
	chapters: ReadonlyArray<{
		number: number;
		title: string;
		recap: string | null;
		text: string;
	}>;
};

const retellReplySchema = z.object({
	story: z.object({
		title: z.string().min(1),
		summary: z.string().min(1),
		about_block: z.string().min(1),
		seo_title: z.string().default(""),
		seo_desc: z.string().default(""),
	}),
	chapters: z
		.array(
			z.object({
				number: z.number().int().min(1),
				title: z.string().min(1),
				recap: z.string().nullish(),
				text: z.string().min(1),
			}),
		)
		.min(1),
});

/** The draft's local path (git-ignored; the owner edits it here). */
export function retellDraftPath(slug: string, lang: string): string {
	return join(import.meta.dirname, "..", "work", slug, `retell.${lang}.json`);
}

function readPrompt(): string {
	return readFileSync(join(import.meta.dirname, "..", "prompts", "retell.md"), "utf8");
}

/** Load the source artifact (the similarity reference). */
async function loadSourceArtifact(io: PipelineIo, slug: string): Promise<string> {
	return io.privateStore.getText(`pipeline/${slug}/source.txt`);
}

/** Fill the versioned prompt with this story's parameters. */
function buildPrompt(params: {
	kind: StoryKind;
	ageMin: number;
	ageMax: number;
	chapterPlan: string;
	sourceRef: string;
	source: string;
}): string {
	return readPrompt()
		.replace("{{STORY_KIND}}", params.kind)
		.replace("{{AGE_MIN}}", String(params.ageMin))
		.replace("{{AGE_MAX}}", String(params.ageMax))
		.replace("{{CHAPTER_PLAN}}", params.chapterPlan)
		.replace("{{SOURCE_REF}}", params.sourceRef)
		.replace("{{SOURCE}}", params.source);
}

const storyRowSchema = z.object({
	type: z.string(),
	age_min: z.number(),
	age_max: z.number(),
	pd_source_ref: z.string(),
	free_chapters: z.number(),
});

export type RetellGeneration = {
	draftPath: string;
	draft: RetellDraft;
	/** Length flags per chapter (recorded on the draft for the owner). */
	lengthFlags: ReadonlyArray<{
		number: number;
		words: number;
		ok: boolean;
		range: readonly [number, number];
	}>;
};

/** Generate the working draft (mode 1). */
export async function generateRetell(
	io: PipelineIo,
	manifest: Manifest,
): Promise<RetellGeneration> {
	const llm = getLlmFor(io, "retell");
	const [storyRow] = await io.d1.rows(
		{
			sql: "SELECT type, age_min, age_max, pd_source_ref, free_chapters FROM stories WHERE id = ?",
			params: [manifest.storyId],
		},
		storyRowSchema,
	);
	if (!storyRow) {
		throw new Error(`story ${manifest.storyId} has no master row — run source first`);
	}
	const source = await loadSourceArtifact(io, manifest.storySlug);
	const kind = storyRow.type as StoryKind;
	const chapterPlan =
		kind === "tale"
			? "one chapter"
			: `episodes of 1200–1600 words (the source's own chapters may be re-divided)`;

	const { data, usage } = await chatJson(llm, {
		messages: [
			{
				role: "system",
				content: buildPrompt({
					kind,
					ageMin: storyRow.age_min,
					ageMax: storyRow.age_max,
					chapterPlan,
					sourceRef: storyRow.pd_source_ref,
					source,
				}),
			},
			{ role: "user", content: "Retell the source above into the JSON shape the prompt requires." },
		],
		schema: retellReplySchema,
	});

	const draft: RetellDraft = {
		story: {
			title: data.story.title,
			summary: data.story.summary,
			about_block: data.story.about_block,
			seo_title: data.story.seo_title,
			seo_desc: data.story.seo_desc,
		},
		chapters: data.chapters
			.sort((a, b) => a.number - b.number)
			.map((chapter) => ({
				number: chapter.number,
				title: chapter.title,
				recap: chapter.recap ?? null,
				text: chapter.text,
			})),
	};
	const lengthFlags = draft.chapters.map((chapter) => {
		const verdict = checkLength(kind, chapter.text);
		return { number: chapter.number, words: verdict.words, ok: verdict.ok, range: verdict.range };
	});

	const draftPath = retellDraftPath(manifest.storySlug, manifest.lang);
	mkdirSync(dirname(draftPath), { recursive: true });
	writeFileSync(
		draftPath,
		JSON.stringify({ ...draft, length_flags: lengthFlags }, null, "\t"),
		"utf8",
	);

	// The generation itself is a paid, finished event — ledger it even though
	// the draft isn't applied yet (apply upserts retell:draft with the
	// owner-edited hash; this item records the request's own cost).
	const cost = priceLlmUsage(llm.model, usage);
	await writeManifest(
		io.state,
		upsertItem(manifest, "retell:generation", {
			status: "done",
			inputHash: inputHash(source),
			costMicrosUsd: cost.costMicros,
			output: { model: llm.model, lengthFlags },
		}),
	);
	return { draftPath, draft, lengthFlags };
}

const chapterI18nRowSchema = z.object({
	id: z.string(),
	text_md: z.string().nullish(),
	text_version: z.number(),
});

export type RetellApplyResult = {
	updatedChapters: number;
	similarityFlags: ReadonlyArray<{ number: number; note: string }>;
	textVersionBumps: ReadonlyArray<number>;
};

/** Apply the owner-edited draft to D1 (mode 2). */
export async function applyRetell(
	io: PipelineIo,
	manifest: Manifest,
	options: {
		draft: RetellDraft;
		editedBy: string | null;
	},
): Promise<RetellApplyResult> {
	const draft = options.draft;
	const _kind = manifest.storyType as StoryKind;
	const source = await loadSourceArtifact(io, manifest.storySlug);
	const now = Date.now();

	// The story bible on the language version (story_i18n carries no
	// updated_at column — the stories master row's timestamp drives freshness).
	// New text takes the version back to draft and clears any recorded
	// native-review sign-off (harden-review-findings 4.1): the sign-off was
	// for the old text, and publish keeps a recorded review, so leaving it
	// would publish unreviewed text as indexable.
	await io.d1.execute({
		sql: "UPDATE story_i18n SET title = ?, summary = ?, about_md = ?, seo_title = ?, seo_desc = ?, edited_by = COALESCE(?, edited_by), status = 'draft', reviewed_by = NULL, reviewed_at = NULL WHERE story_id = ? AND lang = ?",
		params: [
			draft.story.title,
			draft.story.summary,
			draft.story.about_block,
			draft.story.seo_title,
			draft.story.seo_desc,
			options.editedBy,
			manifest.storyId,
			manifest.lang,
		],
	});

	const similarityFlags: Array<{ number: number; note: string }> = [];
	const textVersionBumps: number[] = [];
	let updatedChapters = 0;

	for (const draftChapter of draft.chapters) {
		// The stored episode text opens with its recap (episodes 2+) — the
		// page and the speaker script both read text_md (pipeline/io/recaps.ts).
		const chapter = {
			...draftChapter,
			text: composeChapterText(draftChapter.number, draftChapter.recap, draftChapter.text),
		};
		// Predetermined ids (ULIDs) — a re-division creates the missing chapter
		// with an id that stays stable across re-runs.
		const { chapterId: chapterIdFinal, chapterI18nId: i18nId } = ensureChapterIds(
			manifest.rowIds,
			chapter.number,
			manifest.lang,
		);
		const chapterExists = await io.d1.rows(
			{ sql: "SELECT id FROM chapters WHERE id = ?", params: [chapterIdFinal] },
			z.object({ id: z.string() }),
		);
		if (chapterExists.length === 0) {
			await io.d1.execute({
				sql: "INSERT INTO chapters (id, story_id, number) VALUES (?, ?, ?)",
				params: [chapterIdFinal, manifest.storyId, chapter.number],
			});
		}

		const existing = await io.d1.rows(
			{
				sql: "SELECT id, text_md, text_version FROM chapter_i18n WHERE chapter_id = ? AND lang = ?",
				params: [chapterIdFinal, manifest.lang],
			},
			chapterI18nRowSchema,
		);
		let textVersion = 1;
		if (existing.length === 0) {
			await io.d1.execute({
				sql: "INSERT INTO chapter_i18n (id, chapter_id, lang, title, text_md, est_minutes, text_version, status) VALUES (?, ?, ?, ?, ?, ?, 1, 'draft')",
				params: [
					i18nId,
					chapterIdFinal,
					manifest.lang,
					chapter.title,
					chapter.text,
					estimateMinutes(chapter.text),
				],
			});
		} else {
			textVersion = existing[0].text_version;
			const textChanged = existing[0].text_md !== chapter.text;
			if (textChanged) {
				textVersion += 1;
				textVersionBumps.push(chapter.number);
			}
			await io.d1.execute({
				sql: "UPDATE chapter_i18n SET title = ?, text_md = ?, est_minutes = ?, text_version = ? WHERE id = ?",
				params: [
					chapter.title,
					chapter.text,
					estimateMinutes(chapter.text),
					textVersion,
					existing[0].id,
				],
			});
		}
		updatedChapters += 1;

		// The fresh-retellings gate against the stored source.
		const verdict = checkSimilarity(chapter.text, source);
		await io.d1.execute({
			sql: "UPDATE chapter_i18n SET similarity_flag = ?, similarity_note = ? WHERE chapter_id = ? AND lang = ?",
			params: [verdict.flagged ? 1 : 0, verdict.note, chapterIdFinal, manifest.lang],
		});
		if (verdict.flagged) {
			similarityFlags.push({ number: chapter.number, note: verdict.note ?? "flagged" });
		}
	}

	// The summary lands on the story row too (pages read it from story_i18n,
	// but the master row's updated_at drives listing freshness).
	await io.d1.execute({
		sql: "UPDATE stories SET updated_at = ? WHERE id = ?",
		params: [now, manifest.storyId],
	});

	// The recaps the publish gate checks (no D1 column — the state store).
	await writeRecaps(io.state, manifest.storySlug, manifest.lang, draft.chapters);

	// State: retell applied (the item hash keys to the applied draft text).
	const draftHash = inputHash(
		JSON.stringify(
			draft.chapters.map((chapter) =>
				composeChapterText(chapter.number, chapter.recap, chapter.text),
			),
		),
	);
	let updatedManifest = upsertItem(manifest, "retell:draft", {
		status: "done",
		inputHash: draftHash,
		output: {
			similarityFlags,
			textVersionBumps,
			editedBy: options.editedBy,
		},
	});
	updatedManifest = setStepState(updatedManifest, "retell", { done: true });
	await writeManifest(io.state, updatedManifest);

	return { updatedChapters, similarityFlags, textVersionBumps };
}

/** The full step: generation (no --apply) or apply. */
export async function runRetell(
	io: PipelineIo,
	manifest: Manifest,
	options: {
		apply: boolean;
		draftOverride?: RetellDraft;
		editedBy?: string | null;
	},
): Promise<RetellGeneration | RetellApplyResult> {
	if (options.apply) {
		let draft = options.draftOverride;
		if (!draft) {
			const path = retellDraftPath(manifest.storySlug, manifest.lang);
			if (!existsSync(path)) {
				throw new Error(
					`no working draft at ${path} — run \`pnpm pipeline retell ${manifest.storySlug}\` first, then edit the draft`,
				);
			}
			const parsed = JSON.parse(readFileSync(path, "utf8")) as RetellDraft;
			draft = { story: parsed.story, chapters: parsed.chapters };
		}
		return applyRetell(io, manifest, { draft, editedBy: options.editedBy ?? null });
	}
	return generateRetell(io, manifest);
}
