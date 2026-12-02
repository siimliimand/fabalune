// The `status` command (task 4.5, the ADDED content-pipeline requirement
// "Pipeline status report"): for every story and language in progress, the
// furthest incomplete step, WHAT BLOCKS IT (a missing approval, a failed
// item or an unmet gate) and the cost recorded so far. When publish is the
// waiting step, the gates are evaluated read-only so a missing sign-off is
// named exactly the way publish would name it. No state → "nothing in
// progress" without error (the spec's second scenario, and task 1.7).

import { z } from "zod";
import { evaluatePublishGates } from "../../src/lib/pipeline/publish-gates";
import { type Blocker, furthestIncomplete } from "../../src/lib/pipeline/status-ladder";
import type { PipelineIo } from "../context";
import { listManifests, type Manifest, stepReports } from "../io/manifest";
import { readRecaps, recapForGate } from "../io/recaps";
import { bookendsStatusLines, manifestChapterNumbers } from "./bookends";
import { coverStatusLines } from "./cover";

const storyRowSchema = z.object({ type: z.string(), id: z.string() });
const i18nRowSchema = z.object({
	edited_by: z.string().nullish(),
	about_md: z.string(),
	slug: z.string(),
});
const chapterRowSchema = z.object({
	number: z.number(),
	similarity_flag: z.number(),
	text_md: z.string(),
});
const restrictionRowSchema = z.object({ restricted_until: z.number() });
const englishRowSchema = z.object({ edited_by: z.string().nullish() });

export type StoryStatus = {
	slug: string;
	lang: string;
	waiting: string | null;
	blocker: string | null;
	costUsd: number;
	/** The cover track (add-story-covers decision 1) — never blocks the ladder. */
	cover: string[];
	/** Per-chapter intro/outro state (add-audio-bookends). */
	bookends: string[];
};

/** The blocker reason for one waiting step. */
function blockerText(blocker: Blocker): string | null {
	switch (blocker.kind) {
		case "not_started":
			return null;
		case "waiting_owner":
			return blocker.detail;
		case "failed_item":
			return blocker.detail;
		case "unmet_gate":
			return blocker.detail;
	}
}

/**
 * The publish-step live gate check (read-only): loads the same facts publish
 * would and returns the refusal list — so "waiting for the audio sign-off"
 * is named with the exact gate and remedy.
 */
async function publishGateBlockers(io: PipelineIo, manifest: Manifest): Promise<string[] | null> {
	try {
		const [story] = await io.d1.rows(
			{
				sql: "SELECT id, type, free_chapters, status, source_collection FROM stories WHERE id = ?",
				params: [manifest.storyId],
			},
			storyRowSchema,
		);
		if (!story) {
			return null;
		}
		const [i18n] = await io.d1.rows(
			{
				sql: "SELECT edited_by, about_md, slug FROM story_i18n WHERE story_id = ? AND lang = ?",
				params: [manifest.storyId, manifest.lang],
			},
			i18nRowSchema,
		);
		if (!i18n) {
			return null;
		}
		const chapters = await io.d1.rows(
			{
				sql: `SELECT c.number AS number, ci.similarity_flag AS similarity_flag, ci.text_md AS text_md
					FROM chapters c JOIN chapter_i18n ci ON ci.chapter_id = c.id AND ci.lang = ?
					WHERE c.story_id = ? ORDER BY c.number`,
				params: [manifest.lang, manifest.storyId],
			},
			chapterRowSchema,
		);
		const [restriction] = await io.d1.rows(
			{
				sql: "SELECT restricted_until FROM story_restrictions WHERE story_id = ? AND lang = ?",
				params: [manifest.storyId, manifest.lang],
			},
			restrictionRowSchema,
		);
		const [english] = await io.d1.rows(
			{
				sql: "SELECT edited_by FROM story_i18n WHERE story_id = ? AND lang = ?",
				params: [manifest.storyId, manifest.originLang],
			},
			englishRowSchema,
		);
		const recaps = await readRecaps(io.state, manifest.storySlug, manifest.lang);
		return evaluatePublishGates({
			storySlug: manifest.storySlug,
			lang: manifest.lang,
			aboutMd: i18n.about_md,
			editedBy: i18n.edited_by ?? null,
			englishEditedBy: english?.edited_by ?? null,
			restrictedUntil: restriction?.restricted_until ?? null,
			nowMs: Date.now(),
			sourceRecorded: manifest.items["source:artifact"]?.status === "done",
			chapters: chapters.map((chapter) => ({
				chapterNumber: chapter.number,
				text: chapter.text_md,
				similarityFlag: chapter.similarity_flag === 1,
				recap: recapForGate(recaps, chapter.number, chapter.text_md),
			})),
			storyKind: story.type === "book" ? "book" : "tale",
			lengthOverride: manifest.overrides.length,
			audio: null,
		}).map((refusal) => `${refusal.gate}: ${refusal.detail}`);
	} catch {
		// Offline status (local state dir, no credentials): skip the live check.
		return null;
	}
}

/** The full report across every manifest in the store. */
export async function runStatus(io: PipelineIo): Promise<StoryStatus[]> {
	const manifests = await listManifests(io.state);
	const reports: StoryStatus[] = [];
	for (const manifest of manifests) {
		const steps = stepReports(manifest);
		const waiting = furthestIncomplete(
			Object.fromEntries(steps.map((step) => [step.step, step])) as never,
		);
		let blocker: string | null = waiting?.blocker ? blockerText(waiting.blocker) : null;
		if (waiting?.step === "publish" && (blocker === null || blocker.startsWith("unmet"))) {
			const gates = await publishGateBlockers(io, manifest);
			if (gates && gates.length > 0) {
				blocker = `waiting on publish gates — ${gates.join(" | ")}`;
			}
		}
		// Failed ITEMS surface too (voice lines marked failed after retries).
		const failedItems = Object.entries(manifest.items)
			.filter(([, item]) => item.status === "failed")
			.map(([key, item]) => `${key}: ${item.error ?? "failed"}`);
		if (failedItems.length > 0) {
			blocker = `${blocker ? `${blocker} | ` : ""}${failedItems.join(" | ")}`;
		}
		reports.push({
			slug: manifest.storySlug,
			lang: manifest.lang,
			waiting: waiting ? waiting.step : null,
			blocker,
			costUsd: manifest.costs.totalMicrosUsd / 1_000_000,
			bookends: bookendsStatusLines(manifest, manifestChapterNumbers(manifest)),
			cover: coverStatusLines(
				manifest,
				manifest.storyType === "book"
					? Object.keys(manifest.rowIds.chapterIds)
							.map(Number)
							.sort((a, b) => a - b)
					: [],
			),
		});
	}
	return reports;
}

/** The report the CLI prints. */
export function formatStatus(reports: readonly StoryStatus[]): string {
	if (reports.length === 0) {
		return "No stories in progress — nothing waiting, no costs recorded.";
	}
	return reports
		.map((report) => {
			const waiting = report.waiting ? `waiting at "${report.waiting}"` : "all steps complete";
			const blocker = report.blocker ? `\n    blocker: ${report.blocker}` : "";
			const cover = report.cover.map((line) => `\n    ${line}`).join("");
			const bookends = report.bookends.map((line) => `\n    ${line}`).join("");
			return `${report.slug} [${report.lang}] — ${waiting}, cost so far $${report.costUsd.toFixed(4)}${blocker}${cover}${bookends}`;
		})
		.join("\n");
}
