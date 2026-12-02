// The `bookends` step (add-audio-bookends): drafts, edits and approves the
// spoken intro and outro of every tale and book episode, per language.
//
// CONTRACT (shared with voice/master/qa/publish — do not change the shape
// without updating those callers):
//
//   manifest item `bookends:approval:ch<N>` (N = chapter number, the same
//   numbering voice/master use; a tale is ch1), status "done", output:
//     { intro, outro, digest, approvedBy, approvedAt }
//   where `digest` is the sha256 of the normalized approved text.
//
//   readApprovedBookends() is the ONLY way other steps read bookends.
//
// Working draft (git-ignored, the owner edits it):
//   pipeline/work/<slug>/bookends.<lang>.json
//   { "chapters": { "1": { "intro": "...", "outro": "..." }, "2": { ... } } }

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
	type BookendsDraft,
	bookendsDigest,
	bookendsDraftSchema,
	bookendsTextSchema,
	checkBookends,
	type EpisodePosition,
	episodePosition,
	fillBookendsPrompt,
	INTRO_MAX_WORDS,
	normalizeBookends,
	OUTRO_MAX_WORDS,
	outroGuidance,
	positionLabel,
} from "../../src/lib/pipeline/bookends";
import {
	checkBatchLimit,
	formatMicros,
	limitRefusalMessage,
	type Micros,
	usdToMicros,
} from "../../src/lib/pipeline/cost";
import { promptBody } from "../../src/lib/pipeline/cover";
import { priceLlmUsage } from "../../src/lib/pipeline/pricing";
import type { PipelineIo } from "../context";
import { getLlmFor } from "../context";
import { loadBookendsSettings } from "../io/bookends-config";
import { readPromptFile } from "../io/cover-config";
import { getItem, inputHash, type Manifest, upsertItem, writeManifest } from "../io/manifest";
import { chatJson } from "../providers/llm";
import { textApprovalBlocker } from "./cover";

const WORK_DIR = join(import.meta.dirname, "..", "work");

export type ApprovedBookends = {
	intro: string;
	outro: string;
	/** sha256 (hex) of the normalized approved {intro, outro}. */
	digest: string;
	approvedBy: string;
	approvedAt: string;
};

export type BookendsLookup =
	| { ok: true; bookends: ApprovedBookends }
	| { ok: false; reason: string };

/** The manifest item key of chapter N's bookend approval. */
export function bookendsApprovalKey(chapterNumber: number): string {
	return `bookends:approval:ch${chapterNumber}`;
}

function draftItemKey(chapterNumber: number): string {
	return `bookends:draft:ch${chapterNumber}`;
}

/** The working draft's path. */
export function bookendsWorkFile(slug: string, lang: string): string {
	return join(WORK_DIR, slug, `bookends.${lang}.json`);
}

const approvedSchema = z.object({
	intro: z.string(),
	outro: z.string(),
	digest: z.string().min(1),
	approvedBy: z.string().min(1),
	approvedAt: z.string(),
});

function readApproval(manifest: Manifest, chapterNumber: number): ApprovedBookends | null {
	const item = getItem(manifest, bookendsApprovalKey(chapterNumber));
	if (item?.status !== "done") {
		return null;
	}
	const parsed = approvedSchema.safeParse(item.output);
	return parsed.success ? parsed.data : null;
}

/** The draft file's contents; null when absent; throws on a malformed file. */
function readDraftFile(slug: string, lang: string): BookendsDraft | null {
	const path = bookendsWorkFile(slug, lang);
	if (!existsSync(path)) {
		return null;
	}
	const parsed = bookendsDraftSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
	if (!parsed.success) {
		throw new Error(
			`${path} is not a valid bookends draft ({ "chapters": { "1": { "intro": "...", "outro": "..." } } }): ${parsed.error.message}`,
		);
	}
	return parsed.data;
}

function writeDraftFile(slug: string, lang: string, draft: BookendsDraft): string {
	const path = bookendsWorkFile(slug, lang);
	mkdirSync(dirname(path), { recursive: true });
	const ordered: BookendsDraft = { chapters: {} };
	for (const key of Object.keys(draft.chapters).sort((a, b) => Number(a) - Number(b))) {
		ordered.chapters[key] = draft.chapters[key];
	}
	writeFileSync(path, `${JSON.stringify(ordered, null, "\t")}\n`);
	return path;
}

/**
 * The approved bookends of one chapter, or why there are none: never
 * approved, or the working draft was edited after the approval (stale).
 * The reason names the command that fixes it.
 */
export async function readApprovedBookends(
	_io: PipelineIo,
	manifest: Manifest,
	chapterNumber: number,
): Promise<BookendsLookup> {
	const approval = readApproval(manifest, chapterNumber);
	const flags = `${manifest.storySlug} --lang ${manifest.lang}${manifest.storyType === "book" ? ` --episode ${chapterNumber}` : ""}`;
	if (!approval) {
		return {
			ok: false,
			reason: `chapter ${chapterNumber}: intro/outro not approved — run \`pnpm pipeline bookends ${flags}\` then \`--approve --approved-by <name>\``,
		};
	}
	const draft = readDraftFile(manifest.storySlug, manifest.lang);
	const current = draft?.chapters[String(chapterNumber)];
	if (current && bookendsDigest(current) !== approval.digest) {
		return {
			ok: false,
			reason: `chapter ${chapterNumber}: intro/outro edited since approval — re-run with \`pnpm pipeline bookends ${flags} --approve --approved-by <name>\``,
		};
	}
	return { ok: true, bookends: approval };
}

// ---------------------------------------------------------------------------
// D1 facts (the approved text of the language)
// ---------------------------------------------------------------------------

const storyFactsSchema = z.object({ type: z.string(), title: z.string(), status: z.string() });
const chapterFactsSchema = z.object({
	number: z.number(),
	title: z.string(),
	text_md: z.string(),
});

export async function loadFacts(io: PipelineIo, storyId: string, lang: string) {
	const [story] = await io.d1.rows(
		{
			sql: `SELECT s.type AS type, si.title AS title, si.status AS status
				FROM stories s JOIN story_i18n si ON si.story_id = s.id AND si.lang = ?
				WHERE s.id = ?`,
			params: [lang, storyId],
		},
		storyFactsSchema,
	);
	const chapters = await io.d1.rows(
		{
			sql: `SELECT c.number AS number, ci.title AS title, ci.text_md AS text_md
				FROM chapters c JOIN chapter_i18n ci ON ci.chapter_id = c.id AND ci.lang = ?
				WHERE c.story_id = ? ORDER BY c.number`,
			params: [lang, storyId],
		},
		chapterFactsSchema,
	);
	return { story: story ?? null, chapters };
}

function languageName(lang: string): string {
	return new Intl.DisplayNames(["en"], { type: "language" }).of(lang) ?? lang;
}

// ---------------------------------------------------------------------------
// Draft
// ---------------------------------------------------------------------------

export type BookendsRunOptions = {
	/** Chapter numbers; null = every chapter of the story (a tale: chapter 1). */
	episodes: number[] | null;
	redo: boolean;
	dryRun: boolean;
};

export type BookendsChapterResult = {
	chapter: number;
	position: EpisodePosition;
	status: "drafted" | "kept" | "would-draft";
	intro: string | null;
	outro: string | null;
	warnings: string[];
	problems: string[];
	costMicros: Micros;
};

export type BookendsRunResult = {
	workFile: string;
	chapters: BookendsChapterResult[];
	costMicros: Micros;
	notes: string[];
	/** Dry run: the first prompt that would be sent. */
	prompt: string | null;
};

const replySchema = bookendsTextSchema;

export async function runBookends(
	io: PipelineIo,
	manifest: Manifest,
	options: BookendsRunOptions,
): Promise<{ manifest: Manifest; result: BookendsRunResult }> {
	const slug = manifest.storySlug;
	const lang = manifest.lang;
	const facts = await loadFacts(io, manifest.storyId, lang);
	const blocker = textApprovalBlocker(manifest, facts.story?.status);
	if (blocker) {
		throw new Error(`bookends refused: ${blocker}`);
	}
	if (!facts.story) {
		throw new Error(`bookends refused: no ${lang} text rows for ${slug}`);
	}
	const storyType = facts.story.type === "book" ? "book" : "tale";
	const wanted = options.episodes ?? (storyType === "book" ? null : [1]);
	if (storyType === "tale" && options.episodes && options.episodes.some((n) => n !== 1)) {
		throw new Error(`bookends refused: ${slug} is a tale — it has no episode other than 1`);
	}
	const chapters = facts.chapters.filter((c) => (wanted ? wanted.includes(c.number) : true));
	for (const n of wanted ?? []) {
		if (!chapters.some((c) => c.number === n)) {
			throw new Error(`bookends refused: episode ${n} has no approved ${lang} text`);
		}
	}
	if (chapters.length === 0) {
		throw new Error(`bookends refused: ${slug} has no ${lang} chapters`);
	}

	const settings = loadBookendsSettings(lang);
	const template = promptBody(readPromptFile("bookends.md"));
	const llm = getLlmFor(io, "bookends");
	const chapterCount = facts.chapters.length;
	const draft: BookendsDraft = readDraftFile(slug, lang) ?? { chapters: {} };
	const notes: string[] = [];
	const results: BookendsChapterResult[] = [];
	let firstPrompt: string | null = null;
	let totalCost = 0;
	let current = manifest;

	const pending = chapters.filter((c) => options.redo || !draft.chapters[String(c.number)]);
	// Cost gate: a coarse estimate (prompt chars / 3 input tokens + 150 output).
	if (!options.dryRun && pending.length > 0) {
		const inputTokens = pending.reduce(
			(sum, c) => sum + Math.ceil((template.length + c.text_md.length) / 3),
			0,
		);
		const estimate = priceLlmUsage(llm.model, {
			inputTokens,
			outputTokens: 150 * pending.length,
		}).costMicros;
		const limit = checkBatchLimit(
			manifest.costs.totalMicrosUsd + estimate,
			usdToMicros(io.config.PIPELINE_COST_LIMIT_USD),
		);
		if (!limit.ok) {
			throw new Error(limitRefusalMessage(limit));
		}
	}

	for (const chapter of chapters) {
		const key = String(chapter.number);
		const position = episodePosition(storyType, chapter.number, chapterCount);
		const existing = draft.chapters[key];
		if (existing && !options.redo) {
			const check = checkBookends(existing, position, settings);
			results.push({
				chapter: chapter.number,
				position,
				status: "kept",
				intro: existing.intro,
				outro: existing.outro,
				warnings: check.warnings,
				problems: check.problems,
				costMicros: 0,
			});
			continue;
		}
		const prompt = fillBookendsPrompt(template, {
			LANGUAGE: languageName(lang),
			TITLE: facts.story.title,
			EPISODE_LINE:
				storyType === "book"
					? `, episode ${chapter.number} of ${chapterCount}: "${chapter.title}"`
					: "",
			POSITION: positionLabel(position),
			TONE_GUIDANCE: settings.toneGuidance,
			INTRO_MAX_WORDS: String(INTRO_MAX_WORDS),
			OUTRO_MAX_WORDS: String(OUTRO_MAX_WORDS),
			OUTRO_GUIDANCE: outroGuidance(position),
			STORY_TEXT: chapter.text_md.slice(0, 30_000),
		});
		firstPrompt ??= prompt;
		if (options.dryRun) {
			results.push({
				chapter: chapter.number,
				position,
				status: "would-draft",
				intro: null,
				outro: null,
				warnings: [],
				problems: [],
				costMicros: 0,
			});
			continue;
		}
		const { data, usage } = await chatJson(llm, {
			messages: [
				{ role: "system", content: prompt },
				{ role: "user", content: "Write the intro and the outro." },
			],
			schema: replySchema,
		});
		const cost = priceLlmUsage(llm.model, usage).costMicros;
		totalCost += cost;
		const text = normalizeBookends(data);
		draft.chapters[key] = text;
		// Persist after every chapter so a failure keeps the finished ones.
		writeDraftFile(slug, lang, draft);
		const previous = getItem(current, draftItemKey(chapter.number));
		current = upsertItem(current, draftItemKey(chapter.number), {
			status: "done",
			inputHash: inputHash(
				facts.story.title,
				chapter.text_md,
				position,
				settings.toneGuidance,
				template,
			),
			attempts: (previous?.attempts ?? 0) + 1,
			costMicrosUsd: (previous?.costMicrosUsd ?? 0) + cost,
		});
		await writeManifest(io.state, current);
		const check = checkBookends(text, position, settings);
		results.push({
			chapter: chapter.number,
			position,
			status: "drafted",
			intro: text.intro,
			outro: text.outro,
			warnings: check.warnings,
			problems: check.problems,
			costMicros: cost,
		});
		const approval = readApproval(current, chapter.number);
		if (approval && approval.digest !== bookendsDigest(text)) {
			notes.push(
				`chapter ${chapter.number}: the new draft differs from the approved text — approve again`,
			);
		}
	}
	if (options.dryRun && pending.length > 0) {
		const estimate = priceLlmUsage(llm.model, {
			inputTokens: Math.ceil(
				(template.length * pending.length + pending.reduce((s, c) => s + c.text_md.length, 0)) / 3,
			),
			outputTokens: 150 * pending.length,
		}).costMicros;
		notes.push(`estimated cost: ${formatMicros(estimate)} for ${pending.length} episode(s)`);
	}
	return {
		manifest: current,
		result: {
			workFile: bookendsWorkFile(slug, lang),
			chapters: results,
			costMicros: totalCost,
			notes,
			prompt: options.dryRun ? firstPrompt : null,
		},
	};
}

// ---------------------------------------------------------------------------
// Approve
// ---------------------------------------------------------------------------

export type BookendsApproveOptions = {
	/** Chapter numbers; null = every chapter in the draft file. */
	episodes: number[] | null;
	approvedBy: string;
};

export type BookendsApproveResult = {
	manifest: Manifest;
	approved: Array<{ chapter: number; digest: string; warnings: string[] }>;
};

export async function approveBookends(
	io: PipelineIo,
	manifest: Manifest,
	options: BookendsApproveOptions,
): Promise<BookendsApproveResult> {
	const approvedBy = options.approvedBy.trim();
	if (!approvedBy) {
		throw new Error("approve refused: --approved-by <name> is required");
	}
	const slug = manifest.storySlug;
	const lang = manifest.lang;
	const draft = readDraftFile(slug, lang);
	if (!draft) {
		throw new Error(
			`approve refused: no draft at ${bookendsWorkFile(slug, lang)} — run \`pnpm pipeline bookends ${slug} --lang ${lang}\` first`,
		);
	}
	const numbers = (options.episodes ?? Object.keys(draft.chapters).map(Number)).sort(
		(a, b) => a - b,
	);
	const facts = await loadFacts(io, manifest.storyId, lang);
	const chapterCount = Math.max(facts.chapters.length, ...facts.chapters.map((c) => c.number), 1);
	const settings = loadBookendsSettings(lang);
	const problems: string[] = [];
	const checked: Array<{ n: number; text: { intro: string; outro: string }; warnings: string[] }> =
		[];
	for (const n of numbers) {
		const text = draft.chapters[String(n)];
		if (!text) {
			problems.push(`chapter ${n}: no draft in ${bookendsWorkFile(slug, lang)}`);
			continue;
		}
		const check = checkBookends(
			text,
			episodePosition(manifest.storyType, n, chapterCount),
			settings,
		);
		for (const problem of check.problems) {
			problems.push(`chapter ${n}: ${problem}`);
		}
		checked.push({ n, text: normalizeBookends(text), warnings: check.warnings });
	}
	if (problems.length > 0) {
		throw new Error(`approve refused:\n  ${problems.join("\n  ")}`);
	}
	let updated = manifest;
	const approvedAt = new Date().toISOString();
	const approved: BookendsApproveResult["approved"] = [];
	for (const { n, text, warnings } of checked) {
		const digest = bookendsDigest(text);
		updated = upsertItem(updated, bookendsApprovalKey(n), {
			status: "done",
			inputHash: digest,
			output: {
				intro: text.intro,
				outro: text.outro,
				digest,
				approvedBy,
				approvedAt,
			} satisfies ApprovedBookends,
		});
		approved.push({ chapter: n, digest, warnings });
	}
	await writeManifest(io.state, updated);
	return { manifest: updated, approved };
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/** The chapters the manifest knows (a tale: chapter 1). */
export function manifestChapterNumbers(manifest: Manifest): number[] {
	const numbers = Object.keys(manifest.rowIds.chapterIds)
		.map(Number)
		.sort((a, b) => a - b);
	return numbers.length > 0 || manifest.storyType === "book" ? numbers : [1];
}

/** Status lines per chapter: approved / draft / edited since approval / missing. */
export function bookendsStatusLines(manifest: Manifest, chapters: readonly number[]): string[] {
	let draft: BookendsDraft | null = null;
	try {
		draft = readDraftFile(manifest.storySlug, manifest.lang);
	} catch {
		draft = null;
	}
	return chapters.map((n) => {
		const approval = readApproval(manifest, n);
		const text = draft?.chapters[String(n)];
		if (approval) {
			if (text && bookendsDigest(text) !== approval.digest) {
				return `bookends ch${n}: edited since approval`;
			}
			return `bookends ch${n}: approved by ${approval.approvedBy}`;
		}
		return text ? `bookends ch${n}: draft (not approved)` : `bookends ch${n}: missing`;
	});
}
