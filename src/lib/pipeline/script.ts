/**
 * The speaker script (audio-narration "Speaker script" + "Calm delivery"):
 * an ordered list of lines, each with a speaker, a tone, a pause after the
 * line and the text — the same format the unejutumaa.ee plugin proved
 * (plan §7.7). Speakers MUST be members of the story's cast for the
 * language; tones MUST stay calm (no shouting). Both checks are pure
 * functions so the CLI, the tests and the future admin script editor
 * (C19) all enforce exactly this.
 *
 * The column carries the JSON in `chapter_i18n.script_json` (add-content-model).
 */

import { z } from "zod";

/** The calm-tone blocklist: bedtime audio never shouts or screams. */
export const UNCALM_TONES = [
	"shouting",
	"shout",
	"shouted",
	"screaming",
	"scream",
	"yelling",
	"yell",
	"angry",
	"furiously",
	"panic",
	"panicked",
	"terrified",
] as const;

/** Maximum silence after one line (plan §7.7: pauses capped at 5 s). */
export const MAX_PAUSE_MS = 5000;

export const scriptLineSchema = z.object({
	/** A cast member of the story's cast sheet for this language. */
	speaker: z.string().min(1),
	/** A delivery tone; validated for calmness by `findUncalmLines`. */
	tone: z.string().min(1),
	/** Silence after the line in milliseconds, 0..5000 (plan §7.7). */
	pause_after_ms: z.number().int().min(0).max(MAX_PAUSE_MS),
	/** The spoken text of the line. */
	text: z.string().min(1),
});

export const speakerScriptSchema = z.object({
	lines: z.array(scriptLineSchema).min(1, "a script needs at least one line"),
});

export type ScriptLine = z.infer<typeof scriptLineSchema>;
export type SpeakerScript = z.infer<typeof speakerScriptSchema>;

/**
 * Parse and validate an unknown JSON value (D1 `script_json`, an LLM reply,
 * a pipeline artifact). Throws zod's error listing every offending line —
 * the "Unknown speaker"/"Shouted line" refusals happen below, with names.
 */
export function parseSpeakerScript(value: unknown): SpeakerScript {
	return speakerScriptSchema.parse(value);
}

/**
 * Calm delivery (audio-narration "Calm delivery"): return the lines whose
 * tone calls for shouting or a sudden effect. Line numbers are 1-based so
 * the CLI can name the offender directly ("line 7: shouting").
 */
export function findUncalmLines(script: SpeakerScript): Array<{ line: number; tone: string }> {
	const offenders: Array<{ line: number; tone: string }> = [];
	for (const [index, line] of script.lines.entries()) {
		const tone = line.tone.trim().toLowerCase();
		if (UNCALM_TONES.some((bad) => tone === bad || tone.includes(bad))) {
			offenders.push({ line: index + 1, tone: line.tone });
		}
	}
	return offenders;
}

/**
 * Cast membership (audio-narration "Speaker script"): every speaker must be
 * a member of the story's cast sheet for the language. Returns the unknown
 * speaker names with the line that names them.
 */
export function findUnknownSpeakers(
	script: SpeakerScript,
	cast: readonly string[],
): Array<{ line: number; speaker: string }> {
	const members = new Set(cast);
	const unknown: Array<{ line: number; speaker: string }> = [];
	for (const [index, line] of script.lines.entries()) {
		if (!members.has(line.speaker)) {
			unknown.push({ line: index + 1, speaker: line.speaker });
		}
	}
	return unknown;
}

/**
 * Mixed-voice lines (found on the first production title, 2026-11-30): a
 * non-Narrator line must contain ONLY that character's spoken words. When
 * narration is glued to a quote ("I have an idea," he whispered.), the
 * dialogue render performs the WHOLE line — attribution included — in the
 * character's voice. The audiobook convention keeps every word and the page
 * order intact: the attribution/narration fragments become Narrator lines
 * placed exactly where the prose has them ("X," [Witch] → she told Gretel
 * [Narrator] → "Y." [Witch]). Returns the offenders with the narration
 * remainder that must move to the Narrator.
 */
export function findMixedVoiceLines(
	script: SpeakerScript,
): Array<{ line: number; speaker: string; remainder: string }> {
	const offenders: Array<{ line: number; speaker: string; remainder: string }> = [];
	for (const [index, line] of script.lines.entries()) {
		if (line.speaker === "Narrator") {
			continue;
		}
		const remainder = line.text
			// Quoted speech in every quote style the scripts use. German „…“
			// pairs must strip FIRST — their closing “ is the same codepoint
			// as the English opening “, so an English-first pass mispairs
			// across quotes and swallows the narration between them.
			.replace(/„[^”"“»]*[”"“»]/g, " ")
			.replace(/[“"][^”"]*[”"]/g, " ")
			.replace(/«[^»]*»/g, " ")
			// Punctuation left behind by the strip is not narration.
			.replace(/[^\p{L}\p{N}]/gu, " ")
			.replace(/\s+/g, " ")
			.trim();
		if (remainder.length > 0) {
			offenders.push({ line: index + 1, speaker: line.speaker, remainder });
		}
	}
	return offenders;
}

/**
 * Cast consistency (audio-narration "Cast consistency"): within one story
 * and language a character has exactly one voice — a character mapped to
 * more than one voice id is a conflict. The `(story_id, lang, character)`
 * primary key makes this hard to store, but cast sheets arrive from
 * provider syncs and imports; this check runs before generation.
 */
export function findCastConflicts(
	cast: ReadonlyArray<{ character: string; voiceId: string }>,
): Array<{ character: string; voiceIds: string[] }> {
	const byCharacter = new Map<string, Set<string>>();
	for (const row of cast) {
		const voices = byCharacter.get(row.character) ?? new Set<string>();
		voices.add(row.voiceId);
		byCharacter.set(row.character, voices);
	}
	return [...byCharacter.entries()]
		.filter(([, voices]) => voices.size > 1)
		.map(([character, voices]) => ({ character, voiceIds: [...voices] }));
}

/**
 * Audio tags the pipeline itself may insert into line text. EMPTY: the script
 * step emits plain verbatim prose (prompts/script.md) and never inserts tags.
 * Add a tag here only when a pipeline step deliberately emits it.
 */
export const ALLOWED_AUDIO_TAGS: readonly string[] = [];

/**
 * Bracket audio tags (found reviewing eleven_v4, 2026-12-01): v4-class voices
 * PERFORM `[whispers]`, `[laughs]`, `[pause]`… instead of reading them, so a
 * bracket in line text is an unreviewed stage direction (or an LLM artefact)
 * — rejected unless allow-listed above. A stray lone bracket is rejected too:
 * the model's tag parser is not documented for it.
 */
export function findBracketTags(script: SpeakerScript): Array<{ line: number; tag: string }> {
	const allowed = new Set(ALLOWED_AUDIO_TAGS.map((tag) => tag.toLowerCase()));
	const offenders: Array<{ line: number; tag: string }> = [];
	for (const [index, line] of script.lines.entries()) {
		for (const match of line.text.matchAll(/\[[^[\]]*\]|[[\]]/g)) {
			const tag = match[0];
			if (!allowed.has(tag.toLowerCase())) {
				offenders.push({ line: index + 1, tag });
			}
		}
	}
	return offenders;
}

/** One failed validation, named the way the specs' refusal scenarios need. */
export type ScriptProblem =
	| { kind: "uncalm_tone"; line: number; tone: string }
	| { kind: "unknown_speaker"; line: number; speaker: string }
	| { kind: "cast_conflict"; character: string; voiceIds: string[] }
	| { kind: "mixed_voice_line"; line: number; speaker: string; remainder: string }
	| { kind: "bracket_tag"; line: number; tag: string };

/**
 * The full script gate: schema (throwing parse), calm tones, cast membership
 * and cast consistency in one call. `ok: false` comes with every problem —
 * the CLI prints the whole list, not just the first failure.
 */
export function validateScript(
	scriptValue: unknown,
	cast: ReadonlyArray<{ character: string; voiceId: string }>,
): { ok: true; script: SpeakerScript } | { ok: false; problems: ScriptProblem[] } {
	const parsed = speakerScriptSchema.safeParse(scriptValue);
	if (!parsed.success) {
		// A schema failure is a caller bug or a corrupt artifact: the zod error
		// propagates (the checks below are the editorial gate, not the schema).
		throw parsed.error;
	}
	const script = parsed.data;
	const problems: ScriptProblem[] = [
		...findUncalmLines(script).map(
			({ line, tone }): ScriptProblem => ({ kind: "uncalm_tone", line, tone }),
		),
		...findUnknownSpeakers(
			script,
			cast.map((row) => row.character),
		).map(({ line, speaker }): ScriptProblem => ({ kind: "unknown_speaker", line, speaker })),
		...findCastConflicts(cast).map(
			({ character, voiceIds }): ScriptProblem => ({ kind: "cast_conflict", character, voiceIds }),
		),
		...findMixedVoiceLines(script).map(
			({ line, speaker, remainder }): ScriptProblem => ({
				kind: "mixed_voice_line",
				line,
				speaker,
				remainder,
			}),
		),
		...findBracketTags(script).map(
			({ line, tag }): ScriptProblem => ({ kind: "bracket_tag", line, tag }),
		),
	];
	return problems.length === 0 ? { ok: true, script } : { ok: false, problems };
}
