// The `source` step (content-pipeline "Ordered steps with approvals", task 2.1):
// fetch the public-domain source text, normalize it, keep it as a private
// artifact (the fresh-retellings gate compares retellings against it), and
// create or refresh the story draft — provenance, ages, free_chapters,
// original_author, chapters, the English story_i18n. Idempotent by slug: a
// re-run reuses the manifest's predetermined story id and updates in place.

import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { StoryKind } from "../../src/lib/pipeline/editorial";
import type { PipelineIo } from "../context";
import {
	createManifest,
	ensureChapterIds,
	inputHash,
	type Manifest,
	readManifest,
	setStepState,
	upsertItem,
	writeManifest,
} from "../io/manifest";

export type SourceOptions = {
	slug: string;
	/** The PD source URL (default path). */
	url?: string;
	/** A pre-downloaded source file (offline path; provenance still records the URL). */
	file?: string;
	collection: string;
	ref: string;
	author: string | null;
	ageMin: number;
	ageMax: number;
	kind: StoryKind;
	freeChapters: number;
	chapters: number;
	originLang: string;
	notes: string;
	restrictions: ReadonlyArray<{ lang: string; untilMs: number }>;
};

const storyRowSchema = z.object({ id: z.string() });
const restrictionRowSchema = z.object({ lang: z.string(), restricted_until: z.number() });

/**
 * Normalize fetched source text: strip BOM and HTML scaffolding when the
 * body looks like HTML, unify line endings, collapse blank lines. The
 * artifact is the similarity gate's reference — normalization keeps the
 * comparison fair without touching the words themselves.
 */
export function normalizeSourceText(raw: string): string {
	let text = raw.replace(/^\uFEFF/, "");
	// HTML detection: a leading tag or a doctype. PD sites serve both.
	if (/<\/?[a-z][^>]*>/i.test(text.slice(0, 2000)) || /<!doctype html/i.test(text.slice(0, 2000))) {
		text = text
			.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
			.replace(/<br\s*\/?>/gi, "\n")
			.replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, "\n\n")
			.replace(/<[^>]+>/g, "");
	}
	return text
		.replace(/\r\n?/g, "\n")
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** Fetch + normalize. Tests inject `fetchImpl`. */
export async function fetchSourceText(
	url: string,
	fetchImpl: typeof fetch = fetch,
): Promise<string> {
	const response = await fetchImpl(url);
	if (!response.ok) {
		throw new Error(`source fetch failed: HTTP ${response.status} for ${url}`);
	}
	return normalizeSourceText(await response.text());
}

const SOURCE_STEP = "source" as const;

export async function runSource(io: PipelineIo, options: SourceOptions): Promise<Manifest> {
	// 1. The source artifact first (the retell gate needs it; nothing else
	//    writes until the text is safely stored).
	const text =
		options.file !== undefined
			? normalizeSourceText(await readFile(options.file, "utf8"))
			: await fetchSourceText(options.url ?? "");
	const artifactKey = `pipeline/${options.slug}/source.txt`;
	await io.privateStore.put(artifactKey, text, "text/plain; charset=utf-8");

	// 2. Idempotency: reuse the manifest's predetermined ids when state exists.
	let manifest =
		(await readManifest(io.state, options.slug, options.originLang)) ??
		createManifest({
			storySlug: options.slug,
			lang: options.originLang,
			originLang: options.originLang,
			storyType: options.kind,
			chapterNumbers: Array.from({ length: options.chapters }, (_, i) => i + 1),
		});
	for (let number = 1; number <= options.chapters; number++) {
		ensureChapterIds(manifest.rowIds, number, options.originLang);
	}
	const storyId = manifest.rowIds.storyId;
	const now = Date.now();

	// 3. The story master row: create or refresh (same id every time). A
	//    refresh NEVER touches status — re-running source on a live story
	//    must not unpublish it (only a new row starts as draft).
	const existing = await io.d1.rows(
		{ sql: "SELECT id FROM stories WHERE id = ?", params: [storyId] },
		storyRowSchema,
	);
	if (existing.length > 0) {
		await io.d1.execute({
			sql: "UPDATE stories SET type = ?, origin_lang = ?, source_collection = ?, pd_source_ref = ?, pd_notes = ?, original_author = ?, age_min = ?, age_max = ?, free_chapters = ?, updated_at = ? WHERE id = ?",
			params: [
				options.kind,
				options.originLang,
				options.collection,
				options.ref,
				options.notes,
				options.author,
				options.ageMin,
				options.ageMax,
				options.freeChapters,
				now,
				storyId,
			],
		});
	} else {
		await io.d1.execute({
			sql: "INSERT INTO stories (id, type, origin_lang, source_collection, pd_source_ref, pd_notes, original_author, age_min, age_max, free_chapters, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)",
			params: [
				storyId,
				options.kind,
				options.originLang,
				options.collection,
				options.ref,
				options.notes,
				options.author,
				options.ageMin,
				options.ageMax,
				options.freeChapters,
				now,
				now,
			],
		});
	}

	// 4. Chapters (re-created to the planned count; the PK keeps numbering).
	const chapterRows: Array<{ id: string }> = await io.d1.rows(
		{ sql: "SELECT id FROM chapters WHERE story_id = ? ORDER BY number", params: [storyId] },
		z.object({ id: z.string() }),
	);
	const chapterValues = Array.from({ length: options.chapters }, (_, i) => {
		const number = i + 1;
		const { chapterId } = ensureChapterIds(manifest.rowIds, number, options.originLang);
		return [chapterId, storyId, number];
	});
	for (const [chapterId, sid, number] of chapterValues) {
		if (!chapterRows.some((row) => row.id === chapterId)) {
			await io.d1.execute({
				sql: "INSERT INTO chapters (id, story_id, number) VALUES (?, ?, ?)",
				params: [chapterId, sid, number],
			});
		}
	}

	// 5. The English master draft. Text arrives at `retell --apply`; the row
	//    carries slug/title placeholders until then.
	const _i18nKey = `1:${options.originLang}`;
	const { chapterI18nId } = ensureChapterIds(manifest.rowIds, 1, options.originLang);
	const enRow = await io.d1.rows(
		{
			sql: "SELECT story_id FROM story_i18n WHERE story_id = ? AND lang = ?",
			params: [storyId, options.originLang],
		},
		z.object({ story_id: z.string() }),
	);
	const title = options.slug.replace(/-/g, " ");
	if (enRow.length === 0) {
		await io.d1.execute({
			sql: "INSERT INTO story_i18n (story_id, lang, slug, title, summary, about_md, status) VALUES (?, ?, ?, ?, ?, ?, 'draft')",
			params: [
				storyId,
				options.originLang,
				options.slug,
				title,
				"(draft summary — retell fills this)",
				"(draft about block — retell fills this)",
			],
		});
	}
	await io.d1.execute({
		sql: "INSERT INTO chapter_i18n (id, chapter_id, lang, title, text_md, text_version, status) VALUES (?, ?, ?, ?, ?, 1, 'draft') ON CONFLICT (chapter_id, lang) DO NOTHING",
		params: [chapterI18nId, manifest.rowIds.chapterIds["1"], options.originLang, "Chapter 1", ""],
	});

	// 6. Optional per-market restrictions (content-catalog), idempotent by PK.
	for (const restriction of options.restrictions) {
		const rows = await io.d1.rows(
			{
				sql: "SELECT lang, restricted_until FROM story_restrictions WHERE story_id = ? AND lang = ?",
				params: [storyId, restriction.lang],
			},
			restrictionRowSchema,
		);
		if (rows.length === 0) {
			await io.d1.execute({
				sql: "INSERT INTO story_restrictions (story_id, lang, restricted_until) VALUES (?, ?, ?)",
				params: [storyId, restriction.lang, restriction.untilMs],
			});
		} else if (rows[0].restricted_until !== restriction.untilMs) {
			await io.d1.execute({
				sql: "UPDATE story_restrictions SET restricted_until = ? WHERE story_id = ? AND lang = ?",
				params: [restriction.untilMs, storyId, restriction.lang],
			});
		}
	}

	// 7. State: source done, artifact hash recorded (re-fetch changes nothing
	//    downstream unless --redo rereads it).
	const artifactHash = inputHash(text);
	manifest = upsertItem(manifest, "source:artifact", {
		status: "done",
		inputHash: artifactHash,
		output: { key: artifactKey, bytes: new TextEncoder().encode(text).length },
	});
	manifest = setStepState(manifest, SOURCE_STEP, { done: true });
	await writeManifest(io.state, manifest);
	return manifest;
}
