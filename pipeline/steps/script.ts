// The `script` step (task 2.4): final text + cast sheet → speaker script.
// The LLM drafts lines; the script schema in src/lib/pipeline/script.ts is
// the gate (cast members only, calm tones, pauses ≤ 5 s). On `--apply` the
// validated script is written to `chapter_i18n.script_json` with
// `est_minutes` and the text_version bump, and the finalized script is
// uploaded to the private bucket (audio-narration "Segment retention").
// Re-applying an unchanged script is a no-op (input-hash skip).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { estimateMinutes } from "../../src/lib/pipeline/editorial";
import { priceLlmUsage } from "../../src/lib/pipeline/pricing";
import {
	parseSpeakerScript,
	type SpeakerScript,
	validateScript,
} from "../../src/lib/pipeline/script";
import type { PipelineIo } from "../context";
import { getLlmFor } from "../context";
import { inputHash, type Manifest, setStepState, upsertItem, writeManifest } from "../io/manifest";
import { chatJson } from "../providers/llm";

const scriptReplySchema = z.object({
	lines: z
		.array(
			z.object({
				speaker: z.string().min(1),
				tone: z.string().min(1),
				pause_after_ms: z.number().int().min(0).max(5000),
				text: z.string().min(1),
			}),
		)
		.min(1),
});

const chapterRowSchema = z.object({
	id: z.string(),
	title: z.string(),
	text_md: z.string(),
	script_json: z.string().nullish(),
	text_version: z.number(),
});
const castRowSchema = z.object({
	character: z.string(),
	voice_id: z.string(),
	display_name: z.string(),
	provider_voice_id: z.string(),
	settings_json: z.string().nullish(),
});
const editorRowSchema = z.object({ edited_by: z.string().nullish() });

export function scriptDraftPath(slug: string, lang: string, chapterNumber: number): string {
	return join(import.meta.dirname, "..", "work", slug, `script.${lang}.ch${chapterNumber}.json`);
}

/** The ordered-steps gate: the English editor before audio work begins. */
export async function requireEnglishEditor(io: PipelineIo, manifest: Manifest): Promise<void> {
	const [row] = await io.d1.rows(
		{
			sql: "SELECT edited_by FROM story_i18n WHERE story_id = ? AND lang = ?",
			params: [manifest.storyId, manifest.originLang],
		},
		editorRowSchema,
	);
	if (!row?.edited_by || row.edited_by.trim() === "") {
		throw new Error(
			`script refused: the English master has no recorded editor (edited_by) — approve it with \`pnpm pipeline retell ${manifest.storySlug} --apply --edited-by <name>\` first (content-pipeline ordered steps)`,
		);
	}
}

export type ScriptCastMember = {
	character: string;
	voiceId: string;
	providerVoiceId: string;
	displayName: string;
	settings: {
		stability: number;
		similarityBoost: number;
		style: number;
		useSpeakerBoost: boolean;
	} | null;
};

/** Load the cast sheet for the language (voices joined for generation). */
export async function loadCast(
	io: PipelineIo,
	manifest: Manifest,
	lang: string,
): Promise<ScriptCastMember[]> {
	const rows = await io.d1.rows(
		{
			sql: `SELECT sc.character AS character, sc.voice_id AS voice_id, v.display_name AS display_name,
				v.provider_voice_id AS provider_voice_id, v.settings_json AS settings_json
				FROM story_cast sc JOIN voices v ON v.id = sc.voice_id
				WHERE sc.story_id = ? AND sc.lang = ?`,
			params: [manifest.storyId, lang],
		},
		castRowSchema,
	);
	return rows.map((row) => ({
		character: row.character,
		voiceId: row.voice_id,
		providerVoiceId: row.provider_voice_id,
		displayName: row.display_name,
		settings: row.settings_json ? JSON.parse(row.settings_json) : null,
	}));
}

export type ScriptGeneration = {
	draftPath: string;
	script: SpeakerScript;
	problems: ReturnType<typeof validateScript> extends { ok: false; problems: infer P } ? P : never;
};

/** Generate a script draft for one chapter (validated BEFORE the owner sees it). */
export async function generateScript(
	io: PipelineIo,
	manifest: Manifest,
	chapterNumber: number,
): Promise<ScriptGeneration> {
	await requireEnglishEditor(io, manifest);
	const llm = getLlmFor(io, "script");
	const [chapter] = await io.d1.rows(
		{
			sql: `SELECT ci.id AS id, ci.title AS title, ci.text_md AS text_md, ci.script_json AS script_json, ci.text_version AS text_version
				FROM chapters c JOIN chapter_i18n ci ON ci.chapter_id = c.id AND ci.lang = ?
				WHERE c.story_id = ? AND c.number = ?`,
			params: [manifest.lang, manifest.storyId, chapterNumber],
		},
		chapterRowSchema,
	);
	if (!chapter || chapter.text_md.trim() === "") {
		throw new Error(`chapter ${chapterNumber} has no text — run \`retell --apply\` first`);
	}
	const cast = await loadCast(io, manifest, manifest.lang);
	if (cast.length === 0) {
		throw new Error(
			`no cast for ${manifest.storySlug} (${manifest.lang}) — run \`pnpm pipeline cast set ...\` first`,
		);
	}

	const prompt = readFileSync(join(import.meta.dirname, "..", "prompts", "script.md"), "utf8")
		.replace(
			"{{CAST}}",
			cast.map((member) => `- ${member.character} (voice: ${member.displayName})`).join("\n"),
		)
		.replace("{{EPISODE_TEXT}}", chapter.text_md);

	const { data, usage } = await chatJson(llm, {
		messages: [
			{ role: "system", content: prompt },
			{ role: "user", content: "Write the speaker script for the episode text above." },
		],
		schema: scriptReplySchema,
	});

	// The schema gate runs at GENERATION time: the draft the owner edits is
	// already cast-valid and calm, and validation runs again at --apply.
	const problems = validateScript(
		data,
		cast.map((member) => ({ character: member.character, voiceId: member.voiceId })),
	);
	if (!problems.ok) {
		const script = parseSpeakerScript(data);
		const draftPath = scriptDraftPath(manifest.storySlug, manifest.lang, chapterNumber);
		mkdirSync(dirname(draftPath), { recursive: true });
		writeFileSync(draftPath, JSON.stringify(script, null, "\t"), "utf8");
		const detail = problems.problems.map((problem) => JSON.stringify(problem)).join("; ");
		throw new Error(
			`the generated script fails validation: ${detail} — draft saved for manual fixing at ${draftPath}`,
		);
	}

	const draftPath = scriptDraftPath(manifest.storySlug, manifest.lang, chapterNumber);
	mkdirSync(dirname(draftPath), { recursive: true });
	writeFileSync(draftPath, JSON.stringify(problems.script, null, "\t"), "utf8");

	// Ledger the generation (paid, finished) — apply later upserts script:ch<N>
	// with the owner-edited hash; this item is the request's own cost record.
	const cost = priceLlmUsage(llm.model, usage);
	await writeManifest(
		io.state,
		upsertItem(manifest, `script:ch${chapterNumber}:generation`, {
			status: "done",
			inputHash: inputHash(chapter.text_md),
			costMicrosUsd: cost.costMicros,
			output: { model: llm.model },
		}),
	);
	return { draftPath, script: problems.script, problems: [] as never };
}

const _scriptRowSchema = z.object({ id: z.string(), text_version: z.number() });

export type ScriptApplyResult = {
	chapterNumber: number;
	lines: number;
	textVersion: number;
	versionBumped: boolean;
	retainedKey: string;
};

/** Apply the (owner-edited) script: validate, write D1, retain in R2. */
export async function applyScript(
	io: PipelineIo,
	manifest: Manifest,
	chapterNumber: number,
	scriptOverride?: SpeakerScript,
): Promise<ScriptApplyResult> {
	await requireEnglishEditor(io, manifest);
	const [chapter] = await io.d1.rows(
		{
			sql: `SELECT ci.id AS id, ci.title AS title, ci.text_md AS text_md, ci.script_json AS script_json, ci.text_version AS text_version
				FROM chapters c JOIN chapter_i18n ci ON ci.chapter_id = c.id AND ci.lang = ?
				WHERE c.story_id = ? AND c.number = ?`,
			params: [manifest.lang, manifest.storyId, chapterNumber],
		},
		chapterRowSchema,
	);
	if (!chapter) {
		throw new Error(`chapter ${chapterNumber} has no language row — run \`retell --apply\` first`);
	}
	const cast = await loadCast(io, manifest, manifest.lang);

	let script: SpeakerScript;
	if (scriptOverride) {
		script = scriptOverride;
	} else {
		const path = scriptDraftPath(manifest.storySlug, manifest.lang, chapterNumber);
		if (!existsSync(path)) {
			throw new Error(
				`no script draft at ${path} — run \`pnpm pipeline script ${manifest.storySlug} --chapter ${chapterNumber}\` first`,
			);
		}
		script = parseSpeakerScript(JSON.parse(readFileSync(path, "utf8")));
	}

	// The gate, again, at apply time: the owner may have edited lines in.
	const verdict = validateScript(
		script,
		cast.map((member) => ({ character: member.character, voiceId: member.voiceId })),
	);
	if (!verdict.ok) {
		const detail = verdict.problems.map((problem) => JSON.stringify(problem)).join("; ");
		throw new Error(`script validation failed: ${detail}`);
	}

	// The text_version bump (task 2.4): a NEW script revision keys downstream
	// audio and caches to the new revision. Unchanged script → no bump.
	const scriptHash = inputHash(
		chapter.text_md,
		JSON.stringify(script),
		cast.map((member) => member.voiceId).join(","),
	);
	const previous = manifest.items[`script:ch${chapterNumber}`];
	const unchanged = previous?.status === "done" && previous.inputHash === scriptHash;
	const textVersion = unchanged ? chapter.text_version : chapter.text_version + 1;

	if (!unchanged) {
		await io.d1.execute({
			sql: "UPDATE chapter_i18n SET script_json = ?, est_minutes = ?, text_version = ? WHERE id = ?",
			params: [JSON.stringify(script), estimateMinutes(chapter.text_md), textVersion, chapter.id],
		});
	}

	// Segment retention starts here: the finalized script lives in the
	// private bucket so a single line can be redone without the others.
	const retainedKey = `pipeline/${manifest.storySlug}/${manifest.lang}/script.ch${chapterNumber}.v${textVersion}.json`;
	await io.privateStore.put(
		retainedKey,
		JSON.stringify({ chapterNumber, textVersion, script }, null, "\t"),
		"application/json",
	);

	let updated = upsertItem(manifest, `script:ch${chapterNumber}`, {
		status: "done",
		inputHash: scriptHash,
		output: { lines: script.lines.length, textVersion, retainedKey },
	});
	updated = setStepState(updated, "script", { done: true });
	await writeManifest(io.state, updated);

	return {
		chapterNumber,
		lines: script.lines.length,
		textVersion,
		versionBumped: !unchanged,
		retainedKey,
	};
}

/** The step entry: generation (default) or apply. */
export async function runScript(
	io: PipelineIo,
	manifest: Manifest,
	options: {
		lang: string;
		chapterNumber: number;
		apply: boolean;
	},
): Promise<ScriptGeneration | ScriptApplyResult> {
	return options.apply
		? applyScript(io, manifest, options.chapterNumber)
		: generateScript(io, manifest, options.chapterNumber);
}
