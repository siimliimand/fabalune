// The `localize` step (task 2.3, localization "Localization sheet" +
// add-pipeline-cli design decision 9): produce the localization sheet —
// locally known title, character names, the traditional opening formula,
// the market's version of the tale — as an owner-editable artifact, then
// draft the translation FOLLOWING THE SHEET into a local working draft.
// `--apply` writes the draft translation as a `draft` story_i18n for the
// target language. Review states, per-language casts and the review flow
// stay with C17; the sheet format is chosen here so C17 inherits it.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { estimateMinutes } from "../../src/lib/pipeline/editorial";
import { priceLlmUsage } from "../../src/lib/pipeline/pricing";
import { checkSimilarity } from "../../src/lib/pipeline/similarity";
import type { PipelineIo } from "../context";
import { getLlmFor } from "../context";
import { assertSlug } from "../env";
import {
	ensureChapterIds,
	inputHash,
	type Manifest,
	setStepState,
	upsertItem,
	writeManifest,
} from "../io/manifest";
import { composeChapterText, readRecaps, splitChapterText, writeRecaps } from "../io/recaps";
import { chatJson } from "../providers/llm";
import type { RetellDraft } from "./retell";

export const TARGET_LANG_NAMES: Record<string, string> = {
	en: "English",
	es: "Spanish",
	fr: "French",
	de: "German",
	pt: "Portuguese",
	sv: "Swedish",
	da: "Danish",
	nb: "Norwegian",
	fi: "Finnish",
	// Estonian (et) is deliberately absent — unejutumaa.ee keeps Estonian and
	// Fabaluna excludes it (AGENTS.md brand rule; localization spec).
};

const sheetReplySchema = z.object({
	known_title: z.string(),
	title_note: z.string().default(""),
	character_names: z
		.array(z.object({ original: z.string(), localized: z.string(), note: z.string().default("") }))
		.default([]),
	opening_formula: z.string().default(""),
	closing_formula: z.string().default(""),
	market_version_notes: z.string().default(""),
	pronunciation_hints: z.array(z.object({ word: z.string(), hint: z.string() })).default([]),
});
export type LocalizationSheet = z.infer<typeof sheetReplySchema>;

const translationReplySchema = z.object({
	story: z.object({
		title: z.string().min(1),
		summary: z.string().min(1),
		about_block: z.string().min(1),
		seo_title: z.string().default(""),
		seo_desc: z.string().default(""),
		slug: z.string().optional(),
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

/**
 * Lowercase ASCII, hyphen-separated address slug for a target-language title
 * (localization spec "Localized, stable slugs"): umlauts and ß transliterate
 * (ä→ae, ö→oe, ü→ue, ß→ss), other diacritics drop to their base letter.
 */
export function slugifyTitle(text: string): string {
	return text
		.toLowerCase()
		.replace(/ä/g, "ae")
		.replace(/ö/g, "oe")
		.replace(/ü/g, "ue")
		.replace(/ß/g, "ss")
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

/** The model's suggested slug, normalized; falls back to the title. */
export function localizedSlug(suggested: string | undefined, title: string): string {
	const slug = slugifyTitle(suggested?.trim() ? suggested : title);
	return assertSlug(slug);
}

export function sheetPath(slug: string, lang: string): string {
	return join(import.meta.dirname, "..", "work", slug, `sheet.${lang}.md`);
}

export function retellPathFor(slug: string, lang: string): string {
	return join(import.meta.dirname, "..", "work", slug, `retell.${lang}.json`);
}

function writeDraft(path: string, contents: string): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, contents, "utf8");
}

/** Render the sheet as owner-editable markdown. */
export function renderSheet(sheet: LocalizationSheet, slug: string, lang: string): string {
	return [
		`# Localization sheet — ${slug} → ${lang}`,
		"",
		"> Owner-editable. The translation draft follows THIS sheet; edit here first.",
		"",
		`## Known title`,
		"",
		sheet.known_title,
		"",
		sheet.title_note ? `_${sheet.title_note}_` : "",
		"",
		"## Character names",
		"",
		"| Original | Localized | Note |",
		"| --- | --- | --- |",
		...sheet.character_names.map((row) => `| ${row.original} | ${row.localized} | ${row.note} |`),
		"",
		"## Opening formula",
		"",
		sheet.opening_formula,
		"",
		"## Closing formula",
		"",
		sheet.closing_formula,
		"",
		"## Market version notes",
		"",
		sheet.market_version_notes,
		"",
		"## Pronunciation hints",
		"",
		...sheet.pronunciation_hints.map((row) => `- **${row.word}**: ${row.hint}`),
		"",
	].join("\n");
}

const storyRowSchema = z.object({ type: z.string(), age_min: z.number(), age_max: z.number() });
const chapterRowsSchema = z.object({
	number: z.number(),
	title: z.string(),
	text_md: z.string(),
});
const castRowSchema = z.object({ character: z.string() });
const editorRowSchema = z.object({ edited_by: z.string().nullish() });

/** The ordered-steps gate: no localization before the English master's editor is recorded. */
async function requireEnglishEditor(io: PipelineIo, manifest: Manifest): Promise<void> {
	const [row] = await io.d1.rows(
		{
			sql: "SELECT edited_by FROM story_i18n WHERE story_id = ? AND lang = ?",
			params: [manifest.storyId, manifest.originLang],
		},
		editorRowSchema,
	);
	if (!row?.edited_by || row.edited_by.trim() === "") {
		throw new Error(
			`localization refused: the English master has no recorded editor (edited_by) — approve it with \`pnpm pipeline retell ${manifest.storySlug} --apply --edited-by <name>\` first (content-pipeline ordered steps)`,
		);
	}
}

export type LocalizeRun = {
	sheetPath: string;
	translationPath: string;
	sheet: LocalizationSheet;
	draft: RetellDraft;
};

/**
 * Generate the sheet + the translation draft. Both artifacts land in the
 * work directory; nothing touches D1 until `--apply`.
 */
export async function generateLocalization(
	io: PipelineIo,
	manifest: Manifest,
	lang: string,
): Promise<LocalizeRun> {
	await requireEnglishEditor(io, manifest);
	const llm = getLlmFor(io, "localize");
	const [storyRow] = await io.d1.rows(
		{ sql: "SELECT type, age_min, age_max FROM stories WHERE id = ?", params: [manifest.storyId] },
		storyRowSchema,
	);
	if (!storyRow) {
		throw new Error(`story ${manifest.storyId} has no master row — run source first`);
	}
	const chapters = await io.d1.rows(
		{
			sql: `SELECT c.number AS number, ci.title AS title, ci.text_md AS text_md
				FROM chapters c JOIN chapter_i18n ci ON ci.chapter_id = c.id AND ci.lang = ?
				WHERE c.story_id = ? ORDER BY c.number`,
			params: [manifest.originLang, manifest.storyId],
		},
		chapterRowsSchema,
	);
	if (chapters.length === 0) {
		throw new Error("the English master has no chapter text yet — run `retell --apply` first");
	}
	const cast = await io.d1.rows(
		{
			sql: "SELECT character FROM story_cast WHERE story_id = ? AND lang = ?",
			params: [manifest.storyId, manifest.originLang],
		},
		castRowSchema,
	);
	const sourceExcerpt = chapters[0].text_md.slice(0, 600);

	// 1. The sheet (the versioned prompt is a local file, like retell's).
	const sheetPrompt = readFileSync(
		join(import.meta.dirname, "..", "prompts", "localization-sheet.md"),
		"utf8",
	);
	const sheetFill = sheetPrompt
		.replace(/\{\{TARGET_LANG_NAME\}\}/g, TARGET_LANG_NAMES[lang] ?? lang)
		.replace(/\{\{TARGET_LANG\}\}/g, lang)
		.replace("{{TITLE}}", manifest.storySlug)
		.replace("{{STORY_KIND}}", storyRow.type)
		.replace("{{AGE_MIN}}", String(storyRow.age_min))
		.replace("{{AGE_MAX}}", String(storyRow.age_max))
		.replace("{{CHARACTERS}}", cast.map((row) => row.character).join(", ") || "Narrator")
		.replace("{{OPENING_EXCERPT}}", sourceExcerpt);
	const { data: sheet, usage: sheetUsage } = await chatJson(llm, {
		messages: [
			{ role: "system", content: sheetFill },
			{
				role: "user",
				content: `Produce the localization sheet for ${TARGET_LANG_NAMES[lang] ?? lang}.`,
			},
		],
		schema: sheetReplySchema,
	});
	const sheetArtifact = renderSheet(sheet, manifest.storySlug, lang);
	const sheetFile = sheetPath(manifest.storySlug, lang);
	writeDraft(sheetFile, sheetArtifact);

	// 2. The translation draft, following the sheet.
	// The origin's recaps ride separately (the stored text opens with them;
	// the translation keeps the recap/text split so apply re-composes it).
	const originRecaps = await readRecaps(io.state, manifest.storySlug, manifest.originLang);
	const chaptersJson = chapters.map((chapter) => {
		const split = splitChapterText(chapter.text_md, originRecaps[String(chapter.number)]);
		return {
			number: chapter.number,
			title: chapter.title,
			recap: split.recap,
			text: split.text,
		};
	});
	const { data: translated, usage: translationUsage } = await chatJson(llm, {
		messages: [
			{
				role: "system",
				content: [
					"You translate Fabaluna bedtime stories following their localization sheet EXACTLY:",
					"use the sheet's known title, localized character names, opening and closing formulas,",
					"and respect its market version notes. Warm, clear read-aloud language for children.",
					`Target language: ${TARGET_LANG_NAMES[lang] ?? lang} (${lang}).`,
					'Return JSON: {"story": {"title", "slug", "summary", "about_block", "seo_title", "seo_desc"}, "chapters": [{"number", "title", "recap", "text"}]}.',
					"The slug is the address of the story in the target language: the localized title in lowercase ASCII, words joined by single hyphens, umlauts and ß transliterated (ä→ae, ö→oe, ü→ue, ß→ss), no articles unless part of the known title.",
					"The about_block is 80–150 words in the target language for parents.",
					"Keep chapter numbers and the recap pattern of the source (recap null on chapter 1).",
				].join("\n"),
			},
			{
				role: "user",
				content: `Localize this story.\n\nLOCALIZATION SHEET:\n${sheetArtifact}\n\nSOURCE CHAPTERS (JSON):\n${JSON.stringify(chaptersJson)}`,
			},
		],
		schema: translationReplySchema,
	});
	const draft: RetellDraft = {
		story: {
			...translated.story,
			slug: localizedSlug(translated.story.slug, translated.story.title),
		},
		chapters: translated.chapters
			.sort((a, b) => a.number - b.number)
			.map((chapter) => ({
				number: chapter.number,
				title: chapter.title,
				recap: chapter.recap ?? null,
				text: chapter.text,
			})),
	};
	const translationFile = retellPathFor(manifest.storySlug, lang);
	writeDraft(translationFile, JSON.stringify(draft, null, "\t"));

	// Two paid calls (sheet + translation) — ledger their combined cost as the
	// generation's own record; apply later upserts localize:<lang> separately.
	const cost = priceLlmUsage(llm.model, {
		inputTokens: sheetUsage.inputTokens + translationUsage.inputTokens,
		outputTokens: sheetUsage.outputTokens + translationUsage.outputTokens,
	});
	await writeManifest(
		io.state,
		upsertItem(manifest, `localize:${lang}:generation`, {
			status: "done",
			inputHash: inputHash(chapters.map((chapter) => chapter.text_md).join("\n\u0000")),
			costMicrosUsd: cost.costMicros,
			output: { model: llm.model },
		}),
	);

	return { sheetPath: sheetFile, translationPath: translationFile, sheet, draft };
}

/**
 * Apply the owner-edited translation: a `draft` story_i18n + chapter_i18n
 * rows for the target language, similarity checked against the source.
 */
export async function applyLocalization(
	io: PipelineIo,
	manifest: Manifest,
	lang: string,
	draft: RetellDraft,
): Promise<{ appliedChapters: number }> {
	await requireEnglishEditor(io, manifest);
	const source = await io.privateStore.getText(`pipeline/${manifest.storySlug}/source.txt`);

	// The language version row (draft until its native reviewer signs off).
	const existingI18n = await io.d1.rows(
		{
			sql: "SELECT story_id FROM story_i18n WHERE story_id = ? AND lang = ?",
			params: [manifest.storyId, lang],
		},
		z.object({ story_id: z.string() }),
	);
	if (existingI18n.length === 0) {
		await io.d1.execute({
			sql: "INSERT INTO story_i18n (story_id, lang, slug, title, summary, about_md, seo_title, seo_desc, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft')",
			params: [
				manifest.storyId,
				lang,
				localizedSlug(draft.story.slug, draft.story.title),
				draft.story.title,
				draft.story.summary,
				draft.story.about_block,
				draft.story.seo_title,
				draft.story.seo_desc,
			],
		});
	} else {
		// Same rule as retell --apply: new text means draft and no sign-off
		// (the recorded review was for the old text; harden-review-findings 4.1).
		await io.d1.execute({
			sql: "UPDATE story_i18n SET title = ?, summary = ?, about_md = ?, seo_title = ?, seo_desc = ?, status = 'draft', reviewed_by = NULL, reviewed_at = NULL WHERE story_id = ? AND lang = ?",
			params: [
				draft.story.title,
				draft.story.summary,
				draft.story.about_block,
				draft.story.seo_title,
				draft.story.seo_desc,
				manifest.storyId,
				lang,
			],
		});
	}

	for (const draftChapter of draft.chapters) {
		// The stored episode text opens with its recap (pipeline/io/recaps.ts).
		const chapter = {
			...draftChapter,
			text: composeChapterText(draftChapter.number, draftChapter.recap, draftChapter.text),
		};
		const { chapterId: chapterIdFinal, chapterI18nId } = ensureChapterIds(
			manifest.rowIds,
			chapter.number,
			lang,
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
				sql: "SELECT id FROM chapter_i18n WHERE chapter_id = ? AND lang = ?",
				params: [chapterIdFinal, lang],
			},
			z.object({ id: z.string() }),
		);
		if (existing.length === 0) {
			await io.d1.execute({
				sql: "INSERT INTO chapter_i18n (id, chapter_id, lang, title, text_md, est_minutes, text_version, status) VALUES (?, ?, ?, ?, ?, ?, 1, 'draft')",
				params: [
					chapterI18nId,
					chapterIdFinal,
					lang,
					chapter.title,
					chapter.text,
					estimateMinutes(chapter.text),
				],
			});
		} else {
			await io.d1.execute({
				sql: "UPDATE chapter_i18n SET title = ?, text_md = ?, est_minutes = ? WHERE id = ?",
				params: [chapter.title, chapter.text, estimateMinutes(chapter.text), existing[0].id],
			});
		}
		const verdict = checkSimilarity(chapter.text, source);
		await io.d1.execute({
			sql: "UPDATE chapter_i18n SET similarity_flag = ?, similarity_note = ? WHERE chapter_id = ? AND lang = ?",
			params: [verdict.flagged ? 1 : 0, verdict.note, chapterIdFinal, lang],
		});
	}

	await writeRecaps(io.state, manifest.storySlug, lang, draft.chapters);

	let updated = upsertItem(manifest, `localize:${lang}`, {
		status: "done",
		inputHash: `${manifest.storyId}:${lang}`,
	});
	updated = setStepState(updated, "localize", { done: true });
	await writeManifest(io.state, updated);
	return { appliedChapters: draft.chapters.length };
}

export async function runLocalize(
	io: PipelineIo,
	manifest: Manifest,
	options: {
		lang: string;
		apply: boolean;
	},
): Promise<LocalizeRun | { appliedChapters: number }> {
	// The brand rule (AGENTS.md): Fabaluna excludes Estonian — unejutumaa.ee
	// keeps it. TARGET_LANG_NAMES is the pipeline's target allowlist, so a
	// language outside it (et today) is refused loudly instead of burning an
	// LLM run on drafts the site can never serve.
	if (!(options.lang in TARGET_LANG_NAMES)) {
		throw new Error(
			`unsupported target language "${options.lang}" — Fabaluna localizes to: ${Object.keys(TARGET_LANG_NAMES).join(", ")}`,
		);
	}
	if (options.apply) {
		const path = retellPathFor(manifest.storySlug, options.lang);
		if (!existsSync(path)) {
			throw new Error(
				`no translation draft at ${path} — run \`pnpm pipeline localize ${manifest.storySlug} --lang ${options.lang}\` first`,
			);
		}
		const parsed = JSON.parse(readFileSync(path, "utf8")) as RetellDraft;
		return applyLocalization(io, manifest, options.lang, parsed);
	}
	return generateLocalization(io, manifest, options.lang);
}
