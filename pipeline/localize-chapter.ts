// Per-chapter localize (book flow, owner decision): the sheet once, then ONE
// episode per call. Writes retell.de.chNN.json per episode and merges the
// apply surface retell.de.json. Usage: tsx pipeline/localize-chapter.ts <1..24>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { priceLlmUsage } from "../src/lib/pipeline/pricing.js";
import { buildContext, getLlmFor } from "./context.js";
import { resolveEnv } from "./env.js";
import { getItem, inputHash, readManifest, upsertItem, writeManifest } from "./io/manifest.js";
import { readRecaps, splitChapterText } from "./io/recaps.js";
import { chatJson } from "./providers/llm.js";

const SLUG = "the-wonderful-wizard-of-oz";
const LANG = "de";
const chapterNumber = Number(process.argv[2] ?? "1");
if (!(chapterNumber >= 1 && chapterNumber <= 24)) throw new Error("chapter 1..24");

const io = buildContext(resolveEnv("production"));
const manifest = await readManifest(io.state, SLUG, "en");
if (!manifest) throw new Error("no en manifest");

const [storyRow] = await io.d1.rows(
	{ sql: "SELECT type, age_min, age_max FROM stories WHERE id = ?", params: [manifest.storyId] },
	z.object({ type: z.string(), age_min: z.number(), age_max: z.number() }),
);
if (!storyRow) throw new Error("no story row");
const cast = await io.d1.rows(
	{
		sql: "SELECT character FROM story_cast WHERE story_id = ? AND lang = ?",
		params: [manifest.storyId, "en"],
	},
	z.object({ character: z.string() }),
);

const llm = getLlmFor(io, "localize");
const workDir = join(import.meta.dirname, "work", SLUG);
mkdirSync(workDir, { recursive: true });
const sheetFile = join(workDir, "sheet.de.md");
const applyPath = join(workDir, "retell.de.json");
let _totalMicros = 0;

// --- 1. The sheet (only on the ch1 run; must exist before translations) ---
let sheetArtifact: string;
if (chapterNumber === 1 || !existsSync(sheetFile)) {
	const sheetPrompt = readFileSync(
		join(import.meta.dirname, "prompts", "localization-sheet.md"),
		"utf8",
	);
	const chapters = await io.d1.rows(
		{
			sql: "SELECT ci.text_md AS text_md FROM chapters c JOIN chapter_i18n ci ON ci.chapter_id = c.id AND ci.lang = 'en' WHERE c.story_id = ? AND c.number = 1",
			params: [manifest.storyId],
		},
		z.object({ text_md: z.string() }),
	);
	const sheetFill = sheetPrompt
		.replace(/\{\{TARGET_LANG_NAME\}\}/g, "German")
		.replace(/\{\{TARGET_LANG\}\}/g, LANG)
		.replace("{{TITLE}}", SLUG)
		.replace("{{STORY_KIND}}", storyRow.type)
		.replace("{{AGE_MIN}}", String(storyRow.age_min))
		.replace("{{AGE_MAX}}", String(storyRow.age_max))
		.replace("{{CHARACTERS}}", cast.map((r) => r.character).join(", ") || "Narrator")
		.replace("{{OPENING_EXCERPT}}", chapters[0].text_md.slice(0, 600));
	const sheetSchema = z.object({
		known_title: z.string(),
		title_note: z.string().default(""),
		character_names: z
			.array(
				z.object({ original: z.string(), localized: z.string(), note: z.string().default("") }),
			)
			.default([]),
		opening_formula: z.string().default(""),
		closing_formula: z.string().default(""),
		market_version_notes: z.string().default(""),
		pronunciation_hints: z.array(z.object({ word: z.string(), hint: z.string() })).default([]),
	});
	const { data: sheet, usage: sheetUsage } = await chatJson(llm, {
		messages: [
			{ role: "system", content: sheetFill },
			{ role: "user", content: "Produce the localization sheet for German." },
		],
		schema: sheetSchema,
	});
	// render a plain-markdown sheet like the pipeline's renderSheet
	const lines: string[] = [
		`# Localization sheet — ${SLUG} → ${LANG}`,
		"",
		"> Owner-editable. The translation draft follows THIS sheet; edit here first.",
		"",
		"## Known title",
		"",
		sheet.known_title,
	];
	if (sheet.title_note) lines.push("", `_${sheet.title_note}_`);
	lines.push(
		"",
		"## Character names",
		"",
		"| Original | Localized | Note |",
		"| --- | --- | --- |",
	);
	for (const cn of sheet.character_names)
		lines.push(`| ${cn.original} | ${cn.localized} | ${cn.note} |`);
	lines.push(
		"",
		"## Opening formula",
		"",
		sheet.opening_formula || "(none)",
		"",
		"## Closing formula",
		"",
		sheet.closing_formula || "(none)",
		"",
		"## Market version notes",
		"",
		sheet.market_version_notes || "(none)",
		"",
		"## Pronunciation hints",
		"",
		...sheet.pronunciation_hints.map((h) => `- **${h.word}**: ${h.hint}`),
	);
	sheetArtifact = lines.join("\n");
	writeFileSync(sheetFile, `${sheetArtifact}\n`, "utf8");
	_totalMicros += sheetUsage.inputTokens + sheetUsage.outputTokens ? 0 : 0; // sheet usage priced below
	const sheetCost = priceLlmUsage(llm.model, sheetUsage);
	console.log(`sheet written — cost $${(sheetCost.costMicros / 1_000_000).toFixed(4)}`);
	_totalMicros = sheetCost.costMicros;
} else {
	sheetArtifact = readFileSync(sheetFile, "utf8");
}

// --- 2. The chapter translation ---
const chapterRows = await io.d1.rows(
	{
		sql: "SELECT ci.title AS title, ci.text_md AS text_md FROM chapters c JOIN chapter_i18n ci ON ci.chapter_id = c.id AND ci.lang = 'en' WHERE c.story_id = ? AND c.number = ?",
		params: [manifest.storyId, chapterNumber],
	},
	z.object({ title: z.string(), text_md: z.string() }),
);
if (chapterRows.length === 0) throw new Error(`en chapter ${chapterNumber} missing`);
const originRecaps = await readRecaps(io.state, SLUG, "en");
const split = splitChapterText(chapterRows[0].text_md, originRecaps[String(chapterNumber)]);
const sourceChapter = {
	number: chapterNumber,
	title: chapterRows[0].title,
	recap: split.recap,
	text: split.text,
};

type StoryFields = {
	title: string;
	slug: string;
	summary: string;
	about_block: string;
	seo_title: string;
	seo_desc: string;
};
let storyFields: StoryFields | null = null;
if (existsSync(applyPath)) {
	const d = JSON.parse(readFileSync(applyPath, "utf8"));
	storyFields = d.story ?? null;
}
const schema = z.object({
	story: z.object({
		title: z.string().min(1),
		slug: z.string().default(""),
		summary: z.string().default(""),
		about_block: z.string().default(""),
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
const system = [
	"You translate Fabaluna bedtime stories following their localization sheet EXACTLY:",
	"use the sheet's known title, localized character names, opening and closing formulas,",
	"and respect its market version notes. Warm, clear read-aloud language for children.",
	`Target language: German (de).`,
	'Return JSON: {"story": {"title", "slug", "summary", "about_block", "seo_title", "seo_desc"}, "chapters": [{"number", "title", "recap", "text"}]}.',
	"The about_block is 80–150 words in German for parents.",
	"Keep the chapter number exactly as given. Translate the recap sentence too when the source chapter carries one (recap null on chapter 1); do not add recaps where there are none.",
].join("\n");
const user =
	chapterNumber === 1
		? `Localize chapter 1 of this book AND produce the story-level fields (title, slug, summary, about_block, seo_title, seo_desc) for the whole book in German. The slug for the German address is exactly "${SLUG}" (identical slugs across languages).\n\nLOCALIZATION SHEET:\n${sheetArtifact}\n\nSOURCE CHAPTER (JSON):\n${JSON.stringify(sourceChapter)}`
		: `Localize this chapter. Keep the story-level fields EXACTLY as they are (copy them verbatim):\n${JSON.stringify(storyFields)}\n\nThe slug is "${SLUG}".\n\nLOCALIZATION SHEET:\n${sheetArtifact}\n\nSOURCE CHAPTER (JSON):\n${JSON.stringify(sourceChapter)}`;

const { data, usage } = await chatJson(llm, {
	messages: [
		{ role: "system", content: system },
		{ role: "user", content: user },
	],
	schema,
});
const ep = data.chapters.find((c) => c.number === chapterNumber) ?? data.chapters[0];

// per-chapter file
const perFile = join(workDir, `retell.de.ch${String(chapterNumber).padStart(2, "0")}.json`);
writeFileSync(
	perFile,
	`${JSON.stringify({ chapter: { number: chapterNumber, title: ep.title, recap: ep.recap ?? null, text: ep.text }, length_flags: { words: ep.text.split(/\s+/).filter(Boolean).length } }, null, "\t")}\n`,
	"utf8",
);

// apply surface merge
type Draft = {
	story: StoryFields;
	chapters: Array<{ number: number; title: string; recap: string | null; text: string }>;
};
let draft: Draft;
if (existsSync(applyPath)) draft = JSON.parse(readFileSync(applyPath, "utf8"));
else {
	draft = { story: { ...data.story, slug: SLUG }, chapters: [] };
}
if (chapterNumber === 1) draft.story = { ...data.story, slug: SLUG };
const idx = draft.chapters.findIndex((c) => c.number === chapterNumber);
const entry = { number: chapterNumber, title: ep.title, recap: ep.recap ?? null, text: ep.text };
if (idx >= 0) draft.chapters[idx] = entry;
else draft.chapters.push(entry);
draft.chapters.sort((a, b) => a.number - b.number);
writeFileSync(applyPath, `${JSON.stringify(draft, null, "\t")}\n`, "utf8");

// ledger (cumulative)
const cost = priceLlmUsage(llm.model, usage);
const prev = getItem(manifest, "localize:de:generation");
await writeManifest(
	io.state,
	upsertItem(manifest, "localize:de:generation", {
		status: "done",
		inputHash: inputHash("per-chapter localize"),
		costMicrosUsd: (prev?.costMicrosUsd ?? 0) + cost.costMicros + (chapterNumber === 1 ? 0 : 0),
		output: { model: llm.model, mode: "per-chapter", chapters: [chapterNumber] },
	}),
);
console.log(
	`chapter ${chapterNumber}: "${ep.title}" — ${entry.text.split(/\s+/).filter(Boolean).length} words | cost $${(cost.costMicros / 1_000_000).toFixed(4)}`,
);
