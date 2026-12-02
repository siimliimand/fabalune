/**
 * Cover logic (add-story-covers): the pure parts of the pipeline's cover
 * step. Schemas for series styles, per-story cover settings and the visual
 * brief; prompt assembly; the title check. No IO here — the step in
 * pipeline/steps/cover.ts does the network and file work, and unit tests
 * pin this module.
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// Series styles (pipeline/styles/<id>.json) — design decision 2
// ---------------------------------------------------------------------------

export const styleSchema = z.object({
	id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
	/** Bumped on every wording change; covers record the version they used. */
	version: z.number().int().min(1),
	name: z.string().min(1),
	prompt: z.string().min(20),
	typography: z.string().min(10),
	palette: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(2),
});
export type CoverStyle = z.infer<typeof styleSchema>;

export const DEFAULT_STYLE_ID = "house";

// ---------------------------------------------------------------------------
// Per-story cover settings (pipeline/covers/<slug>.json)
// ---------------------------------------------------------------------------

export const coverSettingsSchema = z.object({
	style: z.string().default(DEFAULT_STYLE_ID),
	/** Designs this story's cover must not imitate (content-pipeline "Trademark checklist"). */
	trademarkChecks: z.array(z.string().min(5)).default([]),
});
export type CoverSettings = z.infer<typeof coverSettingsSchema>;

/**
 * The generic originality rules — sent on EVERY cover, with or without a
 * story checklist (spec: "a story without its own checklist uses the
 * generic rules").
 */
export const GENERIC_TRADEMARK_RULES: readonly string[] = [
	"This is a new, original illustration of a public-domain folk tale. It must not resemble any film, animated series, toy, game or illustrated edition.",
	"Do not imitate Disney, Pixar, DreamWorks, Studio Ghibli or any other studio, brand or named illustrator.",
	"Every character design is original: no costume, colour scheme, hairstyle, silhouette or pose associated with an existing adaptation.",
];

export function trademarkBlock(storyChecks: readonly string[]): string {
	return [...GENERIC_TRADEMARK_RULES, ...storyChecks].map((rule) => `- ${rule}`).join("\n");
}

// ---------------------------------------------------------------------------
// Visual brief — design decisions 3 and 4a
// ---------------------------------------------------------------------------

export const briefReplySchema = z.object({
	characters: z
		.array(z.object({ name: z.string().min(1), description: z.string().min(5) }))
		.min(1)
		.max(4),
	setting: z.string().min(5),
	keyObjects: z.array(z.string().min(1)).max(4).default([]),
	coverScene: z.string().min(10),
	mood: z.array(z.string().min(1)).min(1).max(4),
});
export type BriefReply = z.infer<typeof briefReplySchema>;

export const episodeSceneReplySchema = z.object({ coverScene: z.string().min(10) });

/** The stored brief: the book-level reply plus per-episode scenes. */
export const coverBriefSchema = briefReplySchema.extend({
	/** Zero-padded episode number ("03") → that episode's scene. */
	episodes: z.record(z.string(), z.object({ coverScene: z.string().min(10) })).default({}),
});
export type CoverBrief = z.infer<typeof coverBriefSchema>;

export function episodeKey(episode: number): string {
	return String(episode).padStart(2, "0");
}

/** The `{STORY}` text: the book brief, with the episode's scene when given. */
export function formatBrief(brief: CoverBrief, episode?: number | null): string {
	const scene = episode ? brief.episodes[episodeKey(episode)]?.coverScene : brief.coverScene;
	if (!scene) {
		throw new Error(`the brief has no scene for episode ${episode} — generate it first`);
	}
	const lines = [
		"CHARACTERS:",
		...brief.characters.map((character) => `- ${character.name}: ${character.description}`),
		`SETTING: ${brief.setting}`,
	];
	if (brief.keyObjects.length > 0) {
		lines.push(`KEY OBJECTS: ${brief.keyObjects.join("; ")}`);
	}
	lines.push(`COVER SCENE: ${scene}`, `MOOD: ${brief.mood.join(", ")}`);
	return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Prompt assembly
// ---------------------------------------------------------------------------

/** The prompt body of a prompts/*.md file: everything after the first `---` line. */
export function promptBody(fileContents: string): string {
	const marker = fileContents.search(/^---\s*$/m);
	if (marker < 0) {
		throw new Error("prompt file has no `---` separator");
	}
	return fileContents
		.slice(marker)
		.replace(/^---\s*\n/, "")
		.trim();
}

export type CoverText = {
	/** The published story/book title in the cover's language. */
	title: string;
	/** The published episode title (book episode covers only). */
	episodeTitle?: string | null;
};

/** The exact text lines a cover must carry, in reading order. */
export function expectedLines(text: CoverText): string[] {
	const lines = [text.title.trim()];
	if (text.episodeTitle?.trim()) {
		lines.push(text.episodeTitle.trim());
	}
	lines.push(AUTHOR_LINE);
	return lines;
}

export const AUTHOR_LINE = "fabaluna.com";

function textLinesBlock(text: CoverText): string {
	const lines = [`1. Title: "${text.title.trim()}" (large storybook lettering in the upper third)`];
	if (text.episodeTitle?.trim()) {
		lines.push(
			`2. Episode title: "${text.episodeTitle.trim()}" (smaller, directly under the title)`,
			`3. Author line: "${AUTHOR_LINE}"`,
		);
	} else {
		lines.push(`2. Author line: "${AUTHOR_LINE}"`);
	}
	return lines.join("\n");
}

/** Substitute a cover-image template. Every placeholder must be consumed. */
export function buildImagePrompt(
	template: string,
	params: {
		text: CoverText | null;
		style: CoverStyle;
		trademarkChecks: readonly string[];
		story: string;
	},
): string {
	const values: Record<string, string> = {
		"{STYLE}": `${params.style.prompt.trim()}\nLettering: ${params.style.typography.trim()}`,
		"{TRADEMARK_CHECKS}": trademarkBlock(params.trademarkChecks),
		"{STORY}": params.story.trim(),
	};
	if (params.text) {
		values["{TEXT_LINES}"] = textLinesBlock(params.text);
	}
	let prompt = template;
	for (const [placeholder, value] of Object.entries(values)) {
		prompt = prompt.split(placeholder).join(value);
	}
	const leftover = prompt.match(/\{[A-Z_]+\}/);
	if (leftover) {
		throw new Error(`cover prompt has an unfilled placeholder ${leftover[0]}`);
	}
	return prompt;
}

// ---------------------------------------------------------------------------
// Title check — design decision 6
// ---------------------------------------------------------------------------

/** NFC, whitespace collapsed, case folded; letters and diacritics untouched. */
export function normalizeCoverText(text: string): string {
	return text
		.normalize("NFC")
		.replace(/[‘’‛]/g, "'")
		.replace(/[“”„«»]/g, '"')
		.replace(/\s+/g, " ")
		.trim()
		.toLocaleLowerCase("und");
}

export type TitleCheck = { ok: true } | { ok: false; problems: string[] };

/**
 * Compare the text read back from an image with the text it must carry.
 * Readers split a long title over several lines, so the comparison runs on
 * the joined text: every expected line must appear in order, and nothing
 * else may remain (spec: "no other text").
 */
export function checkCoverText(readLines: readonly string[], text: CoverText): TitleCheck {
	const expected = expectedLines(text).map(normalizeCoverText);
	let remaining = normalizeCoverText(readLines.join(" "));
	const problems: string[] = [];
	for (const line of expected) {
		const index = remaining.indexOf(line);
		if (index < 0) {
			problems.push(`missing or misspelled: "${line}"`);
			continue;
		}
		const before = remaining.slice(0, index).trim();
		if (before) {
			problems.push(`unexpected text: "${before}"`);
		}
		remaining = remaining.slice(index + line.length).trim();
	}
	if (remaining) {
		problems.push(`unexpected text: "${remaining}"`);
	}
	return problems.length === 0 ? { ok: true } : { ok: false, problems };
}

export const ocrReplySchema = z.object({ lines: z.array(z.string()) });

// ---------------------------------------------------------------------------
// Alt text
// ---------------------------------------------------------------------------

export const ALT_TEXT_MAX = 125;

export const altReplySchema = z.object({ alt: z.string().min(1) });

/** A usable alt text, or the reason it is not (approval refuses without one). */
export function validateAltText(alt: string | null | undefined): string | null {
	const value = alt?.trim() ?? "";
	if (!value) {
		return "alt text is missing";
	}
	if (value.length > ALT_TEXT_MAX) {
		return `alt text is ${value.length} characters (max ${ALT_TEXT_MAX})`;
	}
	return null;
}

// ---------------------------------------------------------------------------
// Manifest item keys — design decision 3
// ---------------------------------------------------------------------------

export function coverItemKey(kind: "image" | "approval", episode?: number | null): string {
	return episode ? `cover:${kind}:e${episodeKey(episode)}` : `cover:${kind}`;
}

export const COVER_BRIEF_ITEM = "cover:brief";

/** Private-bucket key of a generated master. */
export function coverMasterKey(
	slug: string,
	lang: string,
	version: number,
	episode?: number | null,
): string {
	const episodePart = episode ? `e${episodeKey(episode)}/` : "";
	return `covers-master/${slug}/${lang}/${episodePart}v${version}.png`;
}

/** Private-bucket key of the stored brief (one per story). */
export function coverBriefKey(slug: string): string {
	return `pipeline/${slug}/cover-brief.json`;
}
