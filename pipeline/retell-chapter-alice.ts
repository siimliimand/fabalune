// Per-chapter LLM retell for alice-in-wonderland — adapted from
// retell-chapter.ts (the Oz variant, another session's WIP; kept separate to
// avoid collisions). Differences:
//   - slug + ages + provenance for Alice;
//   - episode GROUPS: Alice's 12 source chapters are re-divided into 8
//     episodes of 1200–1600 words (editorial-format book rule), so one call
//     may retell TWO source chapters into one episode;
//   - calls run in order and each episode >= 2 receives the previous
//     episode's ending, so the recap field is a true "last time" sentence
//     instead of the model guessing;
//   - episode 1 receives the whole-book episode arc so the story-level
//     fields (title, summary, about_block, seo_*) describe the book, not
//     just chapter 1.
// Usage: tsx pipeline/retell-chapter-alice.ts <episodeNumber 1..8>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { checkLength, type StoryKind } from "../src/lib/pipeline/editorial.js";
import { priceLlmUsage } from "../src/lib/pipeline/pricing.js";
import { buildContext, getLlmFor } from "./context.js";
import { resolveEnv } from "./env.js";
import { getItem, inputHash, readManifest, upsertItem, writeManifest } from "./io/manifest.js";
import { chatJson } from "./providers/llm.js";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const slug = "alice-in-wonderland";
const GROUPS: number[][] = [[1], [2, 3], [4], [5, 6], [7], [8], [9, 10], [11, 12]];
const ARC = [
	"Episode 1 — Alice follows the White Rabbit down the rabbit-hole, grows and shrinks, and gets stuck in a house.",
	"Episode 2 — Alice swims in her own tears, joins a chaotic caucus-race, and is sent to the Rabbit's house by mistake.",
	"Episode 3 — The giant Alice in the White Rabbit's house; meeting a Caterpillar who asks hard questions.",
	"Episode 4 — Advice from the Caterpillar; the Duchess's Pepper Kitchen; Alice rescues the baby (it turns into a pig).",
	"Episode 5 — The Mad Tea-Party with the Hatter, the March Hare and a Dormouse stuck at six o'clock.",
	"Episode 6 — Alice enters the garden, plays croquet with the Queen, and meets the Cheshire Cat's grin.",
	"Episode 7 — The Duchess's moral lessons; the Mock Turtle's underwater school; the Lobster Quadrille.",
	"Episode 8 — The trial of the Knave of Hearts; Alice grows to full size; the cards swarm, and Alice wakes at home.",
];
const episodeNumber = Number(process.argv[2] ?? "1");
if (!(episodeNumber >= 1 && episodeNumber <= GROUPS.length))
	throw new Error(`episode 1..${GROUPS.length}`);

const io = buildContext(resolveEnv("production"));
const manifest = await readManifest(io.state, slug, "en");
if (!manifest) throw new Error("no manifest — run source first");

// Source chapters from the stored artifact (headings: "CHAPTER I." … "CHAPTER XII.").
const source = await io.privateStore.getText(`pipeline/${slug}/source.txt`);
const lines = source.split("\n");
const chapterTexts = new Map<number, string>();
for (let i = 0; i < ROMAN.length; i++) {
	const heading = `CHAPTER ${ROMAN[i]}.`;
	const startIdx = lines.findIndex((l) => l.trim() === heading);
	if (startIdx === -1) throw new Error(`heading "${heading}" not found in source artifact`);
	let endIdx = lines.length;
	for (let j = startIdx + 1; j < lines.length; j++) {
		if (/^CHAPTER [IVX]+\.?$/.test(lines[j].trim())) {
			endIdx = j;
			break;
		}
	}
	chapterTexts.set(i + 1, lines.slice(startIdx, endIdx).join("\n").trim());
}
const episodeSource = (GROUPS[episodeNumber - 1] ?? [])
	.map((n) => chapterTexts.get(n))
	.join("\n\n");
console.log(
	`episode ${episodeNumber} (chapters ${GROUPS[episodeNumber - 1].join("+")}): ${episodeSource.split(/\s+/).filter(Boolean).length} source words`,
);

// Previous episode's ending → a truthful recap.
let previousEnding = "";
if (episodeNumber >= 2) {
	const prevFile = join(
		import.meta.dirname,
		"work",
		slug,
		`retell.en.ch${String(episodeNumber - 1).padStart(2, "0")}.json`,
	);
	if (!existsSync(prevFile))
		throw new Error(`previous episode file missing: ${prevFile} (run episodes in order)`);
	const prev = JSON.parse(readFileSync(prevFile, "utf8")) as {
		chapter: { title: string; text: string };
	};
	previousEnding = `## How the previous episode (${prev.chapter.title}) ended — use ONLY this for the recap field\n\n...${prev.chapter.text.slice(-900)}`;
}

const llm = getLlmFor(io, "retell");
const template = readFileSync(join(import.meta.dirname, "prompts", "retell.md"), "utf8");
const storyFieldsInstruction =
	episodeNumber === 1
		? `exactly ONE episode (number: 1) of 1200-1600 words retelling the chapter text above; also fill the story-level fields (title, summary, about_block, seo_title, seo_desc) for the WHOLE book. The book's 8 episodes are:\n${ARC.map((a) => `- ${a}`).join("\n")}. The source chapter is short: keep every scene and let dialogue and small details breathe so the episode reaches the word range.`
		: `exactly ONE episode (number: ${episodeNumber}) of 1200-1600 words retelling the chapter text above; keep story-level fields unchanged from the existing draft. The recap field is exactly ONE sentence summarizing what happened in the previous episode, based only on the previous-episode ending provided below.`;
const prompt = template
	.replace("{{STORY_KIND}}", "book")
	.replace("{{AGE_MIN}}", "5")
	.replace("{{AGE_MAX}}", "9")
	.replace("{{CHAPTER_PLAN}}", storyFieldsInstruction)
	.replace(
		"{{SOURCE_REF}}",
		`Carroll 1865, "Alice's Adventures in Wonderland", original English text (Wikisource transcription of the 1866 first general-release edition)`,
	)
	.replace("{{SOURCE}}", `${episodeSource}\n\n${previousEnding}`);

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
		{
			role: "user",
			content: "Retell the chapter text above into the JSON shape the prompt requires.",
		},
	],
	schema: episodeSchema,
});

const episode = data.chapters.sort((a, b) => a.number - b.number)[0];
const verdict = checkLength("book" as StoryKind, episode.text);

// Per-episode file (owner's one-file-per-episode surface)
const workDir = join(import.meta.dirname, "work", slug);
mkdirSync(workDir, { recursive: true });
const perFile = join(workDir, `retell.en.ch${String(episodeNumber).padStart(2, "0")}.json`);
writeFileSync(
	perFile,
	`${JSON.stringify(
		{
			chapter: {
				number: episodeNumber,
				title: episode.title,
				recap: episode.recap ?? null,
				text: episode.text,
			},
			length_flags: verdict,
		},
		null,
		"\t",
	)}\n`,
	"utf8",
);

// The apply surface retell.en.json: story fields once, episodes merged by number
const applyPath = join(workDir, "retell.en.json");
type Draft = {
	story: Record<string, string>;
	chapters: Array<{ number: number; title: string; recap: string | null; text: string }>;
};
let draft: Draft;
if (existsSync(applyPath)) {
	draft = JSON.parse(readFileSync(applyPath, "utf8"));
	if (episodeNumber === 1) {
		draft.story = {
			title: data.story.title,
			summary: data.story.summary,
			about_block: data.story.about_block,
			seo_title: data.story.seo_title,
			seo_desc: data.story.seo_desc,
		};
		draft.chapters = [];
	}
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
const existing = draft.chapters.findIndex((c) => c.number === episodeNumber);
const entry = {
	number: episodeNumber,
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

// Ledger the cost (cumulative across per-episode calls)
const cost = priceLlmUsage(llm.model, usage);
const prev = getItem(manifest, "retell:generation");
await writeManifest(
	io.state,
	upsertItem(manifest, "retell:generation", {
		status: "done",
		inputHash: inputHash(source),
		costMicrosUsd: (prev?.costMicrosUsd ?? 0) + cost.costMicros,
		output: { model: llm.model, mode: "per-episode-groups", episodes: [episodeNumber] },
	}),
);

console.log(
	`episode ${episodeNumber}: "${episode.title}" — ${verdict.words} words ${verdict.ok ? "within" : "OUTSIDE"} ${verdict.range[0]}-${verdict.range[1]} | per-file: ${perFile}`,
);
console.log(`llm cost this call: $${(cost.costMicros / 1_000_000).toFixed(4)}`);
