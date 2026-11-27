// The `cast` helper (task 1.7): list/set voices and story_cast rows from the
// command line (content-pipeline "Command-line operation"). Voices are
// provider voices per language (idempotent by provider + provider_voice_id);
// story_cast maps a character label to a voice for one story + language.

import { z } from "zod";
import { findCastConflicts } from "../../src/lib/pipeline/script";
import { newUlid } from "../../src/lib/ulid";
import type { PipelineIo } from "../context";

const voiceRowSchema = z.object({
	id: z.string(),
	provider: z.string(),
	provider_voice_id: z.string(),
	lang: z.string(),
	display_name: z.string(),
	settings_json: z.string().nullish(),
});
const castRowSchema = z.object({
	character: z.string(),
	voice_id: z.string(),
	display_name: z.string(),
	provider_voice_id: z.string(),
});

export type VoiceInput = {
	provider: string;
	providerVoiceId: string;
	lang: string;
	displayName: string;
	settingsJson: string | null;
};

/** Upsert a voice (unique on provider + provider_voice_id → idempotent). */
export async function setVoice(io: PipelineIo, input: VoiceInput): Promise<{ id: string }> {
	const settings = input.settingsJson ? JSON.stringify(JSON.parse(input.settingsJson)) : null;
	const existing = await io.d1.rows(
		{
			sql: "SELECT id FROM voices WHERE provider = ? AND provider_voice_id = ?",
			params: [input.provider, input.providerVoiceId],
		},
		z.object({ id: z.string() }),
	);
	if (existing.length > 0) {
		await io.d1.execute({
			sql: "UPDATE voices SET lang = ?, display_name = ?, settings_json = ? WHERE provider = ? AND provider_voice_id = ?",
			params: [input.lang, input.displayName, settings, input.provider, input.providerVoiceId],
		});
		return { id: existing[0].id };
	}
	const id = newUlid();
	await io.d1.execute({
		sql: "INSERT INTO voices (id, provider, provider_voice_id, lang, display_name, settings_json) VALUES (?, ?, ?, ?, ?, ?)",
		params: [id, input.provider, input.providerVoiceId, input.lang, input.displayName, settings],
	});
	return { id };
}

export async function listVoices(
	io: PipelineIo,
	lang: string | null,
): Promise<
	Array<{
		id: string;
		provider: string;
		providerVoiceId: string;
		lang: string;
		displayName: string;
	}>
> {
	const rows = await io.d1.rows(
		{
			sql: lang
				? "SELECT id, provider, provider_voice_id, lang, display_name FROM voices WHERE lang = ? ORDER BY display_name"
				: "SELECT id, provider, provider_voice_id, lang, display_name FROM voices ORDER BY lang, display_name",
			params: lang ? [lang] : [],
		},
		voiceRowSchema,
	);
	return rows.map((row) => ({
		id: row.id,
		provider: row.provider,
		providerVoiceId: row.provider_voice_id,
		lang: row.lang,
		displayName: row.display_name,
	}));
}

export type CastInput = {
	storyId: string;
	lang: string;
	character: string;
	voiceId: string;
};

/** Assign a character to a voice (PK (story, lang, character) → idempotent). */
export async function setCastMember(io: PipelineIo, input: CastInput): Promise<void> {
	await io.d1.execute({
		sql: "INSERT INTO story_cast (story_id, lang, character, voice_id) VALUES (?, ?, ?, ?) ON CONFLICT (story_id, lang, character) DO UPDATE SET voice_id = excluded.voice_id",
		params: [input.storyId, input.lang, input.character, input.voiceId],
	});
	// Cast consistency (audio-narration): the assignment must leave the cast
	// with one voice per character.
	const rows = await io.d1.rows(
		{
			sql: "SELECT character, voice_id FROM story_cast WHERE story_id = ? AND lang = ?",
			params: [input.storyId, input.lang],
		},
		z.object({ character: z.string(), voice_id: z.string() }),
	);
	const conflicts = findCastConflicts(
		rows.map((row) => ({ character: row.character, voiceId: row.voice_id })),
	);
	if (conflicts.length > 0) {
		throw new Error(`cast consistency violated: ${JSON.stringify(conflicts)}`);
	}
}

export async function listCast(
	io: PipelineIo,
	storyId: string,
	lang: string,
): Promise<
	Array<{ character: string; voiceId: string; displayName: string; providerVoiceId: string }>
> {
	const rows = await io.d1.rows(
		{
			sql: `SELECT sc.character AS character, sc.voice_id AS voice_id, v.display_name AS display_name, v.provider_voice_id AS provider_voice_id
				FROM story_cast sc JOIN voices v ON v.id = sc.voice_id
				WHERE sc.story_id = ? AND sc.lang = ? ORDER BY sc.character`,
			params: [storyId, lang],
		},
		castRowSchema,
	);
	return rows.map((row) => ({
		character: row.character,
		voiceId: row.voice_id,
		displayName: row.display_name,
		providerVoiceId: row.provider_voice_id,
	}));
}
