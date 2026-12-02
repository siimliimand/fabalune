// The `cover` step (add-story-covers): a separate track next to the
// narration ladder — it never blocks publishing text or audio.
//
//   precondition: the language's text is approved (retell applied for the
//   origin language, localize applied for the others) →
//   brief: one English visual brief per story (private bucket + an editable
//   copy in pipeline/work/<slug>/cover-brief.en.json; owner edits are picked
//   up by hash), with a scene per book episode →
//   image: generate → read the text back → compare; on repeated misspelling
//   generate a text-free picture and draw the text in code →
//   candidate vN stored as a PNG master (private bucket + local copy) with an
//   alt-text draft →
//   --approve: bound to the candidate's sha256, refuses without alt text →
//   publishCover: four sizes uploaded (approval checked by the upload guard),
//   THEN the D1 cover columns, THEN revalidation.
//
// Generated images are not deterministic, so an existing candidate is never
// regenerated without --redo (content-pipeline "No silent regeneration").

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { catalogTags, storyTags } from "../../src/lib/cache-tags";
import { isLang, type Lang } from "../../src/lib/languages";
import {
	checkBatchLimit,
	formatMicros,
	limitRefusalMessage,
	type Micros,
	usdToMicros,
} from "../../src/lib/pipeline/cost";
import {
	altReplySchema,
	briefReplySchema,
	buildImagePrompt,
	COVER_BRIEF_ITEM,
	type CoverBrief,
	type CoverText,
	checkCoverText,
	coverBriefKey,
	coverBriefSchema,
	coverItemKey,
	coverMasterKey,
	episodeKey,
	episodeSceneReplySchema,
	formatBrief,
	ocrReplySchema,
	promptBody,
	validateAltText,
} from "../../src/lib/pipeline/cover";
import { estimateImageRequest, priceLlmUsage } from "../../src/lib/pipeline/pricing";
import { COVER_SIZES, type CoverSize, coverAssetPath } from "../../src/lib/player/artwork";
import { sectionPath } from "../../src/lib/sections";
import type { PipelineIo } from "../context";
import { getLlmFor } from "../context";
import { loadCoverSettings, loadStyle, readPromptFile } from "../io/cover-config";
import { drawCoverText, encodeCoverSizes, toSquareMaster } from "../io/cover-render";
import {
	getItem,
	inputHash,
	type Manifest,
	readManifest,
	upsertItem,
	writeManifest,
} from "../io/manifest";
import { revalidate } from "../io/revalidate";
import { generateImage, type ImageConfig } from "../providers/image";
import { chatJson } from "../providers/llm";
import { sha256Hex } from "./master";
import { uploadPublished } from "./publish";

const WORK_DIR = join(import.meta.dirname, "..", "work");

// ---------------------------------------------------------------------------
// Recorded state shapes (manifest item outputs)
// ---------------------------------------------------------------------------

const candidateSchema = z.object({
	version: z.number().int().min(1),
	masterKey: z.string(),
	sha256: z.string(),
	inputHash: z.string(),
	fallback: z.boolean(),
	readLines: z.array(z.string()),
	styleId: z.string(),
	styleVersion: z.number().int(),
	model: z.string(),
	alt: z.string().nullish(),
	createdAt: z.string(),
});
type Candidate = z.infer<typeof candidateSchema>;

const imageOutputSchema = z.object({
	current: z.number().int().min(1),
	candidates: z.array(candidateSchema).min(1),
});
type ImageOutput = z.infer<typeof imageOutputSchema>;

const approvalOutputSchema = z.object({
	version: z.number().int().min(1),
	sha256: z.string(),
	approvedBy: z.string().min(1),
	approvedAt: z.number().int(),
	alt: z.string().min(1),
	/** The cover_version last written to D1 (null until published). */
	publishedVersion: z.number().int().nullish(),
});
export type CoverApproval = z.infer<typeof approvalOutputSchema>;

export function readImageOutput(manifest: Manifest, episode?: number | null): ImageOutput | null {
	const output = getItem(manifest, coverItemKey("image", episode))?.output;
	const parsed = imageOutputSchema.safeParse(output);
	return parsed.success ? parsed.data : null;
}

export function readApproval(manifest: Manifest, episode?: number | null): CoverApproval | null {
	const output = getItem(manifest, coverItemKey("approval", episode))?.output;
	const parsed = approvalOutputSchema.safeParse(output);
	return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------
// D1 facts
// ---------------------------------------------------------------------------

const storyFactsSchema = z.object({
	type: z.string(),
	title: z.string(),
	slug: z.string(),
	status: z.string(),
});
const chapterFactsSchema = z.object({
	number: z.number(),
	chapter_i18n_id: z.string(),
	title: z.string(),
	text_md: z.string(),
	status: z.string(),
});

type StoryFacts = z.infer<typeof storyFactsSchema>;
type ChapterFacts = z.infer<typeof chapterFactsSchema>;

export async function loadFacts(
	io: PipelineIo,
	storyId: string,
	lang: string,
): Promise<{ story: StoryFacts | null; chapters: ChapterFacts[] }> {
	const [story] = await io.d1.rows(
		{
			sql: `SELECT s.type AS type, si.title AS title, si.slug AS slug, si.status AS status
				FROM stories s JOIN story_i18n si ON si.story_id = s.id AND si.lang = ?
				WHERE s.id = ?`,
			params: [lang, storyId],
		},
		storyFactsSchema,
	);
	const chapters = await io.d1.rows(
		{
			sql: `SELECT c.number AS number, ci.id AS chapter_i18n_id, ci.title AS title, ci.text_md AS text_md, ci.status AS status
				FROM chapters c JOIN chapter_i18n ci ON ci.chapter_id = c.id AND ci.lang = ?
				WHERE c.story_id = ? ORDER BY c.number`,
			params: [lang, storyId],
		},
		chapterFactsSchema,
	);
	return { story: story ?? null, chapters };
}

/** A language version is live (its page is served) once published or beta. */
function isLive(status: string): boolean {
	return status === "published" || status === "beta";
}

/**
 * content-pipeline "Cover production": the language's text must be approved.
 * Two proofs count: the pipeline recorded the apply step (retell for the
 * origin language, localize for the others), or the language version is
 * already live (published/beta) in D1 — publish only ever ships an approved
 * text. The second matters for hand-bootstrapped translation manifests that
 * never recorded `localize` (the gap add-localize-target-manifest closes).
 */
export function textApprovalBlocker(manifest: Manifest, liveStatus?: string | null): string | null {
	if (liveStatus && isLive(liveStatus)) {
		return null;
	}
	const step = manifest.lang === manifest.originLang ? "retell" : "localize";
	return manifest.steps[step]?.doneAt
		? null
		: `the ${manifest.lang} text is not approved yet — run \`${step}\` --apply first`;
}

// ---------------------------------------------------------------------------
// Work-folder files (the owner's editing surface)
// ---------------------------------------------------------------------------

function workFile(slug: string, name: string): string {
	return join(WORK_DIR, slug, name);
}

function writeWork(path: string, contents: string | Uint8Array): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, contents);
}

function coverStem(lang: string, episode?: number | null): string {
	return episode ? `cover.${lang}.e${episodeKey(episode)}` : `cover.${lang}`;
}

const altDraftSchema = z.object({
	version: z.number().int(),
	sha256: z.string(),
	alt: z.string(),
});

// ---------------------------------------------------------------------------
// Brief
// ---------------------------------------------------------------------------

type BriefResult = { brief: CoverBrief; costMicros: Micros; generated: string[] };

/**
 * Load (or produce) the story's brief and, for an episode, that episode's
 * scene. Owner edits in the work file win: a work file whose content differs
 * from the stored brief is validated and stored.
 */
export async function ensureBrief(
	io: PipelineIo,
	slug: string,
	originFacts: { story: StoryFacts; chapters: ChapterFacts[] },
	episode: number | null,
	dryRun: boolean,
): Promise<BriefResult> {
	const path = workFile(slug, "cover-brief.en.json");
	const storedText = await io.state.read(coverBriefKey(slug));
	let brief: CoverBrief | null = storedText ? coverBriefSchema.parse(JSON.parse(storedText)) : null;
	const generated: string[] = [];
	let costMicros = 0;

	if (existsSync(path)) {
		const local = coverBriefSchema.parse(JSON.parse(readFileSync(path, "utf8")));
		if (!brief || JSON.stringify(local) !== JSON.stringify(brief)) {
			brief = local;
			generated.push("brief imported from the work folder (owner edit)");
		}
	}

	const llm = getLlmFor(io, "cover");
	if (!brief) {
		if (dryRun) {
			throw new Error("dry run: the story has no brief yet — run without --dry-run to generate it");
		}
		const storyText = originFacts.chapters
			.map((chapter) => `## ${chapter.title}\n\n${chapter.text_md}`)
			.join("\n\n")
			.slice(0, 60_000);
		const { data, usage } = await chatJson(llm, {
			messages: [
				{ role: "system", content: promptBody(readPromptFile("cover-brief.md")) },
				{ role: "user", content: `Title: ${originFacts.story.title}\n\nStory:\n${storyText}` },
			],
			schema: briefReplySchema,
		});
		costMicros += priceLlmUsage(llm.model, usage).costMicros;
		brief = { ...data, episodes: {} };
		generated.push("brief generated");
	}

	if (episode && !brief.episodes[episodeKey(episode)]) {
		const chapter = originFacts.chapters.find((c) => c.number === episode);
		if (!chapter) {
			throw new Error(`episode ${episode} has no origin-language text yet`);
		}
		if (dryRun) {
			throw new Error(`dry run: episode ${episode} has no scene yet — run without --dry-run`);
		}
		const bookContext = formatBrief(brief).replace(/COVER SCENE:.*\n/, "");
		const { data, usage } = await chatJson(llm, {
			messages: [
				{ role: "system", content: promptBody(readPromptFile("cover-episode-scene.md")) },
				{
					role: "user",
					content: `Book: ${originFacts.story.title}\n\nThe book's fixed brief:\n${bookContext}\n\nEpisode ${episode}: ${chapter.title}\n\n${chapter.text_md.slice(0, 30_000)}`,
				},
			],
			schema: episodeSceneReplySchema,
		});
		costMicros += priceLlmUsage(llm.model, usage).costMicros;
		brief = { ...brief, episodes: { ...brief.episodes, [episodeKey(episode)]: data } };
		generated.push(`episode ${episode} scene generated`);
	}

	if (generated.length > 0 && !dryRun) {
		const serialized = JSON.stringify(brief, null, "\t");
		await io.state.write(coverBriefKey(slug), serialized);
		writeWork(path, `${serialized}\n`);
	} else if (!existsSync(path) && !dryRun) {
		writeWork(path, `${JSON.stringify(brief, null, "\t")}\n`);
	}
	return { brief, costMicros, generated };
}

// ---------------------------------------------------------------------------
// Title reader
// ---------------------------------------------------------------------------

async function readCoverText(
	io: PipelineIo,
	png: Uint8Array,
): Promise<{ lines: string[]; costMicros: Micros }> {
	const llm = getLlmFor(io, "cover-ocr");
	const { data, usage } = await chatJson(llm, {
		messages: [
			{
				role: "user",
				content: [
					{
						type: "text",
						text: 'Transcribe every piece of text visible in this image exactly as written, letter for letter, keeping accents and umlauts. Return json: {"lines": ["..."]} with one entry per separate text line, top to bottom. Do not correct spelling. Return {"lines": []} when there is no text.',
					},
					{
						type: "image_url",
						image_url: { url: `data:image/png;base64,${Buffer.from(png).toString("base64")}` },
					},
				],
			},
		],
		schema: ocrReplySchema,
	});
	return { lines: data.lines, costMicros: priceLlmUsage(llm.model, usage).costMicros };
}

// ---------------------------------------------------------------------------
// Generate
// ---------------------------------------------------------------------------

export type CoverRunOptions = {
	episode: number | null;
	redo: boolean;
	dryRun: boolean;
};

export type CoverRunResult = {
	status: "generated" | "kept" | "dry-run";
	version: number | null;
	fallback: boolean;
	stale: boolean;
	attempts: number;
	costMicros: Micros;
	imagePath: string | null;
	altPath: string | null;
	alt: string | null;
	trademarkChecks: string[];
	hasChecklist: boolean;
	notes: string[];
	prompt: string | null;
};

function imageConfig(io: PipelineIo): ImageConfig {
	const llm = getLlmFor(io, "cover");
	return {
		baseUrl: llm.baseUrl,
		apiKey: llm.apiKey,
		model: io.config.IMAGE_MODEL,
		quality: io.config.IMAGE_QUALITY,
	};
}

export async function runCover(
	io: PipelineIo,
	manifest: Manifest,
	options: CoverRunOptions,
): Promise<CoverRunResult> {
	const { episode } = options;
	const slug = manifest.storySlug;
	const lang = manifest.lang;
	const notes: string[] = [];

	const facts = await loadFacts(io, manifest.storyId, lang);
	const blocker = textApprovalBlocker(manifest, facts.story?.status);
	if (blocker) {
		throw new Error(`cover refused: ${blocker}`);
	}
	if (!facts.story) {
		throw new Error(`cover refused: no ${lang} text rows for ${slug}`);
	}
	if (episode && facts.story.type !== "book") {
		throw new Error(
			`cover refused: ${slug} is a ${facts.story.type}, episode covers are for books`,
		);
	}
	const chapter = episode ? facts.chapters.find((c) => c.number === episode) : null;
	if (episode && !chapter) {
		throw new Error(`cover refused: episode ${episode} has no approved ${lang} text`);
	}
	const text: CoverText = {
		title: facts.story.title,
		episodeTitle: chapter ? chapter.title : null,
	};

	const originFacts =
		lang === manifest.originLang
			? facts
			: await loadFacts(io, manifest.storyId, manifest.originLang);
	if (!originFacts.story) {
		throw new Error(`cover refused: no origin-language (${manifest.originLang}) text for ${slug}`);
	}

	const { settings, hasChecklist } = loadCoverSettings(slug);
	if (!hasChecklist) {
		notes.push(
			`WARNING: no story-specific trademark checklist (pipeline/covers/${slug}.json) — only the generic rules apply`,
		);
	}
	const style = loadStyle(settings.style);
	const briefResult = await ensureBrief(
		io,
		slug,
		{ story: originFacts.story, chapters: originFacts.chapters },
		episode,
		options.dryRun,
	);
	notes.push(...briefResult.generated);
	const story = formatBrief(briefResult.brief, episode);
	const prompt = buildImagePrompt(promptBody(readPromptFile("cover-image.md")), {
		text,
		style,
		trademarkChecks: settings.trademarkChecks,
		story,
	});
	const hash = inputHash(
		text.title,
		text.episodeTitle ?? "",
		style.id,
		style.version,
		JSON.stringify(settings.trademarkChecks),
		story,
		prompt,
		io.config.IMAGE_MODEL,
	);

	// Recorded brief cost lands on the origin manifest (one brief per story).
	if (briefResult.costMicros > 0 && !options.dryRun) {
		const origin =
			lang === manifest.originLang ? null : await readManifest(io.state, slug, manifest.originLang);
		const target = origin ?? manifest;
		const previous = getItem(target, COVER_BRIEF_ITEM);
		const updated = upsertItem(target, COVER_BRIEF_ITEM, {
			status: "done",
			inputHash: inputHash(JSON.stringify(briefResult.brief)),
			costMicrosUsd: (previous?.costMicrosUsd ?? 0) + briefResult.costMicros,
		});
		if (origin) {
			await writeManifest(io.state, updated);
		} else {
			manifest = updated;
		}
	}

	const itemKey = coverItemKey("image", episode);
	const existing = readImageOutput(manifest, episode);
	const current = existing?.candidates.find((c) => c.version === existing.current) ?? null;
	const base: CoverRunResult = {
		status: "kept",
		version: current?.version ?? null,
		fallback: current?.fallback ?? false,
		stale: current !== null && current.inputHash !== hash,
		attempts: 0,
		costMicros: briefResult.costMicros,
		imagePath: null,
		altPath: workFile(slug, `${coverStem(lang, episode)}.json`),
		alt: current?.alt ?? null,
		trademarkChecks: settings.trademarkChecks,
		hasChecklist,
		notes,
		prompt,
	};
	if (current && !options.redo) {
		if (base.stale) {
			notes.push(
				"the inputs changed since this candidate was generated (title, style, checklist or brief) — pass --redo to generate a new one",
			);
		}
		if (!options.dryRun) {
			await writeManifest(io.state, manifest);
		}
		base.imagePath = workFile(slug, `${coverStem(lang, episode)}.v${current.version}.png`);
		return base;
	}

	const retries = io.config.COVER_TITLE_RETRIES;
	const limitMicros = usdToMicros(io.config.PIPELINE_COST_LIMIT_USD);
	const estimate =
		estimateImageRequest(io.config.IMAGE_MODEL, prompt.length).costMicros * (retries + 2);
	const limit = checkBatchLimit(manifest.costs.totalMicrosUsd + estimate, limitMicros);
	if (!limit.ok) {
		throw new Error(limitRefusalMessage(limit));
	}
	if (options.dryRun) {
		notes.push(
			`estimated worst case: ${formatMicros(estimate)} (${retries + 1} attempts + fallback)`,
		);
		return { ...base, status: "dry-run" };
	}

	const config = imageConfig(io);
	let costMicros = 0;
	let attempts = 0;
	let master: Uint8Array<ArrayBuffer> | null = null;
	let readLines: string[] = [];
	let fallback = false;
	for (let attempt = 0; attempt <= retries; attempt++) {
		attempts++;
		const image = await generateImage(config, prompt);
		costMicros += image.costMicros;
		const png = await toSquareMaster(image.bytes);
		const read = await readCoverText(io, png);
		costMicros += read.costMicros;
		const check = checkCoverText(read.lines, text);
		if (check.ok) {
			master = png;
			readLines = read.lines;
			break;
		}
		notes.push(`attempt ${attempt + 1}: title check failed — ${check.problems.join("; ")}`);
	}
	if (!master) {
		attempts++;
		const noTextPrompt = buildImagePrompt(promptBody(readPromptFile("cover-image-notext.md")), {
			text: null,
			style,
			trademarkChecks: settings.trademarkChecks,
			story,
		});
		const image = await generateImage(config, noTextPrompt);
		costMicros += image.costMicros;
		const drawn = await drawCoverText(await toSquareMaster(image.bytes), text);
		const read = await readCoverText(io, drawn);
		costMicros += read.costMicros;
		const check = checkCoverText(read.lines, text);
		if (!check.ok) {
			// Drawn in code, so the spelling is exact; a mismatch here means the
			// picture itself carries stray text. Keep it for the approver to judge.
			notes.push(
				`fallback check: ${check.problems.join("; ")} — inspect the image before approving`,
			);
		}
		master = drawn;
		readLines = read.lines;
		fallback = true;
		notes.push("used the fallback: text-free picture with the title drawn in code");
	}

	const version = Math.max(0, ...(existing?.candidates.map((c) => c.version) ?? [])) + 1;
	const masterKey = coverMasterKey(slug, lang, version, episode);
	await io.privateStore.put(masterKey, master, "image/png");
	const sha256 = sha256Hex(master);
	const imagePath = workFile(slug, `${coverStem(lang, episode)}.v${version}.png`);
	writeWork(imagePath, master);

	// Alt-text draft in the cover's language (the approver edits it).
	const llm = getLlmFor(io, "cover");
	const scene = episode
		? briefResult.brief.episodes[episodeKey(episode)]?.coverScene
		: briefResult.brief.coverScene;
	const altReply = await chatJson(llm, {
		messages: [
			{ role: "system", content: promptBody(readPromptFile("cover-alt.md")) },
			{
				role: "user",
				content: `Language: ${lang}\nTitle: ${text.episodeTitle ? `${text.title} – ${text.episodeTitle}` : text.title}\nThe picture shows: ${scene}`,
			},
		],
		schema: altReplySchema,
	});
	costMicros += priceLlmUsage(llm.model, altReply.usage).costMicros;
	const alt = altReply.data.alt.trim();
	const altProblem = validateAltText(alt);
	if (altProblem) {
		notes.push(`alt draft needs editing before approval: ${altProblem}`);
	}
	const altPath = workFile(slug, `${coverStem(lang, episode)}.json`);
	writeWork(altPath, `${JSON.stringify({ version, sha256, alt }, null, "\t")}\n`);

	const candidate: Candidate = {
		version,
		masterKey,
		sha256,
		inputHash: hash,
		fallback,
		readLines,
		styleId: style.id,
		styleVersion: style.version,
		model: io.config.IMAGE_MODEL,
		alt,
		createdAt: new Date().toISOString(),
	};
	const previousCost = getItem(manifest, itemKey)?.costMicrosUsd ?? 0;
	const updated = upsertItem(manifest, itemKey, {
		status: "done",
		inputHash: hash,
		attempts: (getItem(manifest, itemKey)?.attempts ?? 0) + attempts,
		costMicrosUsd: previousCost + costMicros,
		output: {
			current: version,
			candidates: [...(existing?.candidates ?? []), candidate],
		} satisfies ImageOutput,
	});
	await writeManifest(io.state, updated);

	return {
		...base,
		status: "generated",
		version,
		fallback,
		stale: false,
		attempts,
		costMicros: costMicros + briefResult.costMicros,
		imagePath,
		altPath,
		alt,
	};
}

// ---------------------------------------------------------------------------
// Approve
// ---------------------------------------------------------------------------

export type ApproveOptions = {
	episode: number | null;
	approvedBy: string;
	/** Overrides the alt text in the work file. */
	alt: string | null;
};

export async function approveCover(
	io: PipelineIo,
	manifest: Manifest,
	options: ApproveOptions,
): Promise<{ manifest: Manifest; approval: CoverApproval }> {
	const { episode } = options;
	const output = readImageOutput(manifest, episode);
	const candidate = output?.candidates.find((c) => c.version === output.current);
	if (!output || !candidate) {
		throw new Error("approve refused: no cover candidate — run the cover step first");
	}
	const approvedBy = options.approvedBy.trim();
	if (!approvedBy) {
		throw new Error("approve refused: --approved-by <name> is required");
	}
	let alt = options.alt;
	if (alt === null) {
		const path = workFile(manifest.storySlug, `${coverStem(manifest.lang, episode)}.json`);
		if (existsSync(path)) {
			const draft = altDraftSchema.parse(JSON.parse(readFileSync(path, "utf8")));
			if (draft.sha256 !== candidate.sha256) {
				throw new Error(
					`approve refused: ${path} belongs to v${draft.version}, the current candidate is v${candidate.version} — re-run the cover step or pass --alt`,
				);
			}
			alt = draft.alt;
		} else {
			alt = candidate.alt ?? null;
		}
	}
	const altProblem = validateAltText(alt);
	if (altProblem) {
		throw new Error(`approve refused: ${altProblem} (content-pipeline "Cover approval")`);
	}
	// Bind the approval to the exact stored image.
	const stored = await io.privateStore.get(candidate.masterKey);
	if (sha256Hex(stored) !== candidate.sha256) {
		throw new Error(
			`approve refused: the stored master ${candidate.masterKey} does not match the recorded image (sha256 mismatch)`,
		);
	}
	const previous = readApproval(manifest, episode);
	const approval: CoverApproval = {
		version: candidate.version,
		sha256: candidate.sha256,
		approvedBy,
		approvedAt: Date.now(),
		alt: (alt as string).trim(),
		publishedVersion: previous?.publishedVersion ?? null,
	};
	const updated = upsertItem(manifest, coverItemKey("approval", episode), {
		status: "done",
		inputHash: candidate.sha256,
		output: approval,
	});
	await writeManifest(io.state, updated);
	return { manifest: updated, approval };
}

// ---------------------------------------------------------------------------
// Publish
// ---------------------------------------------------------------------------

export type PublishCoverResult = {
	episode: number | null;
	version: number;
	keys: string[];
	statement: { sql: string; params: Array<string | number | null> };
	paths: string[];
};

/**
 * Upload the approved cover's four files and return the D1 statement that
 * records it. Files first: D1 must never point at a missing file. The caller
 * executes the statement (alone, or inside publish's batch) and revalidates.
 */
export async function placeCover(
	io: PipelineIo,
	manifest: Manifest,
	params: {
		episode: number | null;
		slug: string;
		chapterI18nId: string | null;
		lang: Lang;
	},
): Promise<PublishCoverResult | null> {
	const { episode } = params;
	const approval = readApproval(manifest, episode);
	if (!approval) {
		return null;
	}
	const output = readImageOutput(manifest, episode);
	const candidate = output?.candidates.find((c) => c.version === approval.version);
	if (!candidate) {
		throw new Error(`cover v${approval.version} is approved but its candidate record is missing`);
	}
	const master = await io.privateStore.get(candidate.masterKey);
	const approved = sha256Hex(master) === approval.sha256;
	const sizes = await encodeCoverSizes(master);
	const keys: string[] = [];
	for (const size of Object.keys(COVER_SIZES) as CoverSize[]) {
		const key = coverAssetPath(params.lang, params.slug, size, episode);
		await uploadPublished(io, key, sizes[size], COVER_SIZES[size].contentType, {
			coverApproved: approved,
		});
		keys.push(key);
	}
	const columns = "cover_version = ?, cover_alt = ?, cover_approved_by = ?, cover_approved_at = ?";
	const values = [approval.version, approval.alt, approval.approvedBy, approval.approvedAt];
	const statement = episode
		? {
				sql: `UPDATE chapter_i18n SET ${columns} WHERE id = ?`,
				params: [...values, params.chapterI18nId],
			}
		: {
				sql: `UPDATE story_i18n SET ${columns} WHERE story_id = ? AND lang = ?`,
				params: [...values, manifest.storyId, params.lang],
			};
	const storyPath = `${sectionPath(params.lang, "stories")}/${params.slug}`;
	return {
		episode,
		version: approval.version,
		keys,
		statement,
		paths: episode ? [`${storyPath}/${episode}`] : [storyPath],
	};
}

/**
 * Re-encode an ALREADY published cover from its stored approved master and
 * upload only the size files that are missing in the public bucket (the 768
 * WebP added by fix-site-review-findings task 1.6). D1 and the cover version
 * are untouched, so existing URLs and caches stay valid; running it before
 * the page code that references the new size ships keeps every srcset entry
 * resolvable. Idempotent: present files are left alone.
 */
export async function backfillCoverSizes(
	io: PipelineIo,
	manifest: Manifest,
	params: { episode: number | null; dryRun?: boolean },
): Promise<{ uploaded: string[]; present: string[] }> {
	const { episode } = params;
	const lang = manifest.lang;
	if (!isLang(lang)) {
		throw new Error(`"${lang}" is not an enabled site language`);
	}
	const facts = await loadFacts(io, manifest.storyId, lang);
	if (!facts.story) {
		throw new Error("the language version has no story_i18n row");
	}
	const slug = facts.story.slug;
	const approval = readApproval(manifest, episode);
	if (!approval || approval.publishedVersion === null || approval.publishedVersion === undefined) {
		throw new Error("no published cover to backfill — approve and publish it first");
	}
	const candidate = readImageOutput(manifest, episode)?.candidates.find(
		(c) => c.version === approval.publishedVersion,
	);
	if (!candidate) {
		throw new Error(`the published cover v${approval.publishedVersion} has no candidate record`);
	}
	const uploaded: string[] = [];
	const present: string[] = [];
	const missing: CoverSize[] = [];
	for (const size of Object.keys(COVER_SIZES) as CoverSize[]) {
		const key = coverAssetPath(lang, slug, size, episode);
		if (await io.publicStore.head(key)) {
			present.push(key);
		} else {
			missing.push(size);
		}
	}
	if (missing.length === 0 || params.dryRun) {
		return {
			uploaded: params.dryRun
				? missing.map((size) => coverAssetPath(lang, slug, size, episode))
				: uploaded,
			present,
		};
	}
	const master = await io.privateStore.get(candidate.masterKey);
	const sizes = await encodeCoverSizes(master);
	const approved = sha256Hex(master) === approval.sha256;
	for (const size of missing) {
		const key = coverAssetPath(lang, slug, size, episode);
		await uploadPublished(io, key, sizes[size], COVER_SIZES[size].contentType, {
			coverApproved: approved,
		});
		uploaded.push(key);
	}
	return { uploaded, present };
}

/** Record that a cover is now live in D1 (publishedVersion on the approval item). */
export function markCoverPublished(
	manifest: Manifest,
	episode: number | null,
	version: number,
): Manifest {
	const approval = readApproval(manifest, episode);
	if (!approval) {
		return manifest;
	}
	return upsertItem(manifest, coverItemKey("approval", episode), {
		status: "done",
		inputHash: approval.sha256,
		output: { ...approval, publishedVersion: version },
	});
}

/**
 * Publish an approved cover of an already-live language version on its own
 * (after `--approve`): files → D1 → revalidate. Returns null when the
 * language version is not live yet (publish will place it).
 */
export async function publishCover(
	io: PipelineIo,
	manifest: Manifest,
	episode: number | null,
): Promise<PublishCoverResult | null> {
	const lang = manifest.lang;
	if (!isLang(lang)) {
		throw new Error(`"${lang}" is not an enabled site language`);
	}
	const facts = await loadFacts(io, manifest.storyId, lang);
	if (!facts.story || !isLive(facts.story.status)) {
		return null;
	}
	const chapter = episode ? facts.chapters.find((c) => c.number === episode) : null;
	if (episode && (!chapter || !isLive(chapter.status))) {
		return null;
	}
	const { revalidateToken, siteOrigin } = io.config.resolved;
	if (!revalidateToken || !siteOrigin) {
		throw new Error(
			`.env.pipeline is missing REVALIDATE_TOKEN_${io.config.resolved.env.toUpperCase()} / SITE_ORIGIN — checked before any upload`,
		);
	}
	const placed = await placeCover(io, manifest, {
		episode,
		slug: facts.story.slug,
		chapterI18nId: chapter?.chapter_i18n_id ?? null,
		lang,
	});
	if (!placed) {
		return null;
	}
	await io.d1.execute(placed.statement);
	await revalidate(
		{ siteOrigin, revalidateToken },
		{
			tags: [...storyTags(manifest.storyId, lang), ...catalogTags(lang)],
			paths: placed.paths,
		},
	);
	await writeManifest(io.state, markCoverPublished(manifest, episode, placed.version));
	return placed;
}

/** Status-report lines for the cover track of one manifest (design decision 1). */
export function coverStatusLines(manifest: Manifest, episodes: readonly number[]): string[] {
	const coverLine = (episode: number | null): string => {
		const output = readImageOutput(manifest, episode);
		const approval = readApproval(manifest, episode);
		const label = episode ? `episode ${episode}` : "cover";
		if (!output) {
			return `${label}: pending (no candidate)`;
		}
		if (approval?.publishedVersion && approval.publishedVersion === approval.version) {
			const newer =
				output.current > approval.version
					? ` (candidate v${output.current} awaiting approval)`
					: "";
			return `${label}: published v${approval.version}${newer}`;
		}
		if (approval && approval.version === output.current) {
			return `${label}: approved v${approval.version} by ${approval.approvedBy}, not yet live`;
		}
		return `${label}: candidate v${output.current} awaiting approval`;
	};
	const lines = [coverLine(null)];
	for (const episode of episodes) {
		lines.push(coverLine(episode));
	}
	if (!loadCoverSettings(manifest.storySlug).hasChecklist) {
		lines.push(`WARNING: no trademark checklist (pipeline/covers/${manifest.storySlug}.json)`);
	}
	return lines;
}
