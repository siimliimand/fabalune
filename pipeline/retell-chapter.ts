// Per-chapter LLM retell (owner decision for books): ONE episode per call,
// per-chapter file retell.en.chNN.json + merged apply surface retell.en.json.
// Usage: tsx pipeline/retell-chapter.ts <chapterNumber 1..24>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { checkLength, type StoryKind } from "../src/lib/pipeline/editorial.js";
import { priceLlmUsage } from "../src/lib/pipeline/pricing.js";
import { buildContext, getLlmFor } from "./context.js";
import { resolveEnv } from "./env.js";
import { getItem, inputHash, readManifest, upsertItem, writeManifest } from "./io/manifest.js";
import { chatJson } from "./providers/llm.js";

const ROMAN = [
	"I",
	"II",
	"III",
	"IV",
	"V",
	"VI",
	"VII",
	"VIII",
	"IX",
	"X",
	"XI",
	"XII",
	"XIII",
	"XIV",
	"XV",
	"XVI",
	"XVII",
	"XVIII",
	"XIX",
	"XX",
	"XXI",
	"XXII",
	"XXIII",
	"XXIV",
];
const slug = "the-wonderful-wizard-of-oz";
const chapterNumber = Number(process.argv[2] ?? "1");
if (!(chapterNumber >= 1 && chapterNumber <= 24)) throw new Error("chapter 1..24");

const io = buildContext(resolveEnv("production"));
const manifest = await readManifest(io.state, slug, "en");
if (!manifest) throw new Error("no manifest — run source first");

// Chapter text from the stored source artifact (headings: "Introduction", "Chapter I" ...).
const source = await io.privateStore.getText(`pipeline/${slug}/source.txt`);
const heading = chapterNumber === 0 ? "Introduction" : `Chapter ${ROMAN[chapterNumber - 1]}`;
const lines = source.split("\n");
const startIdx = lines.findIndex((l) => l.trim() === heading);
if (startIdx === -1) throw new Error(`heading "${heading}" not found in source artifact`);
let endIdx = lines.length;
for (let i = startIdx + 1; i < lines.length; i++) {
	const t = lines[i].trim();
	if (/^Chapter [IVXLC]+$/.test(t) || t === "Introduction") {
		endIdx = i;
		break;
	}
}
const chapterText = lines.slice(startIdx, endIdx).join("\n").trim();
console.log(
	`chapter ${chapterNumber} (${heading}): ${chapterText.split(/\s+/).filter(Boolean).length} source words`,
);

const llm = getLlmFor(io, "retell");
const template = readFileSync(join(import.meta.dirname, "prompts", "retell.md"), "utf8");
const prompt = template
	.replace("{{STORY_KIND}}", "book")
	.replace("{{AGE_MIN}}", "5")
	.replace("{{AGE_MAX}}", "10")
	.replace(
		"{{CHAPTER_PLAN}}",
		chapterNumber === 1
			? "exactly ONE episode (number: 1) of 1200-1600 words retelling the chapter above; also fill the story-level fields (title, summary, about_block, seo_title, seo_desc) for the whole book"
			: "exactly ONE episode covering the chapter above (episode word count 1200-1600); keep story-level fields unchanged from the existing draft",
	)
	.replace(
		"{{SOURCE_REF}}",
		`Baum 1900, "The Wonderful Wizard of Oz", ${heading} — original English (Project Gutenberg #55)`,
	)
	.replace("{{SOURCE}}", chapterText);

const episodeSchema = z.object({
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

const { data, usage } = await chatJson(llm, {
	messages: [
		{ role: "system", content: prompt },
		{ role: "user", content: "Retell the chapter above into the JSON shape the prompt requires." },
	],
	schema: episodeSchema,
});

const episode = data.chapters.sort((a, b) => a.number - b.number)[0];
const verdict = checkLength("book" as StoryKind, episode.text);

// Per-chapter file (owner's one-file-per-episode surface)
const workDir = join(import.meta.dirname, "work", slug);
mkdirSync(workDir, { recursive: true });
const perFile = join(workDir, `retell.en.ch${String(chapterNumber).padStart(2, "0")}.json`);
writeFileSync(
	perFile,
	`${JSON.stringify({ chapter: { number: chapterNumber, title: episode.title, recap: episode.recap ?? null, text: episode.text }, length_flags: verdict }, null, "\t")}\n`,
	"utf8",
);

// The apply surface retell.en.json: story fields once, chapters merged by number
const applyPath = join(workDir, "retell.en.json");
type Draft = {
	story: Record<string, string>;
	chapters: Array<{ number: number; title: string; recap: string | null; text: string }>;
};
let draft: Draft;
if (existsSync(applyPath)) {
	draft = JSON.parse(readFileSync(applyPath, "utf8"));
} else {
	draft = {
		story: {
			title: data.story.title,
			summary: data.story.summary,
			about_block: data.story.about_block,
			seo_title: data.story.seo_title,
			seo_desc: data.story.seo_desc,
		},
		chapters: [],
	};
}
if (draft.story.title !== data.story.title && chapterNumber !== 1) {
	// keep the story-level fields from episode 1's call
	console.log(`note: story fields kept from existing draft (title: ${draft.story.title})`);
}
const existing = draft.chapters.findIndex((c) => c.number === chapterNumber);
const entry = {
	number: chapterNumber,
	title: episode.title,
	recap: episode.recap ?? null,
	text: episode.text,
};
if (existing >= 0) draft.chapters[existing] = entry;
else draft.chapters.push(entry);
draft.chapters.sort((a, b) => a.number - b.number);
const flags = draft.chapters.map((c) => checkLength("book" as StoryKind, c.text));
writeFileSync(
	applyPath,
	`${JSON.stringify({ ...draft, length_flags: flags }, null, "\t")}\n`,
	"utf8",
);

// Ledger the cost (cumulative across per-chapter calls)
const cost = priceLlmUsage(llm.model, usage);
const prev = getItem(manifest, "retell:generation");
await writeManifest(
	io.state,
	upsertItem(manifest, "retell:generation", {
		status: "done",
		inputHash: inputHash(source),
		costMicrosUsd: (prev?.costMicrosUsd ?? 0) + cost.costMicros,
		output: { model: llm.model, mode: "per-chapter", chapters: [chapterNumber] },
	}),
);

console.log(
	`chapter ${chapterNumber}: "${episode.title}" — ${verdict.words} words ${verdict.ok ? "within" : "OUTSIDE"} ${verdict.range[0]}-${verdict.range[1]} | per-file: ${perFile}`,
);
console.log(`llm cost this call: $${(cost.costMicros / 1_000_000).toFixed(4)}`);
