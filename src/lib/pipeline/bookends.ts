// Pure logic of the `bookends` step (add-audio-bookends): the reply schema,
// word caps, episode position, the approval digest and the text checks. No
// IO — the step (pipeline/steps/bookends.ts) wires it to the LLM, the work
// folder and the manifest.

import { createHash } from "node:crypto";
import { z } from "zod";

export const INTRO_MAX_WORDS = 60;
export const OUTRO_MAX_WORDS = 50;

export type EpisodePosition = "tale" | "first" | "middle" | "last";

/** The model's reply and the unit of editing/approval: one episode's pair. */
export const bookendsTextSchema = z.object({
	intro: z.string(),
	outro: z.string(),
});
export type BookendsText = z.infer<typeof bookendsTextSchema>;

/** The working draft: `pipeline/work/<slug>/bookends.<lang>.json`. */
export const bookendsDraftSchema = z.object({
	chapters: z.record(z.string(), bookendsTextSchema),
});
export type BookendsDraft = z.infer<typeof bookendsDraftSchema>;

/** `pipeline/bookends/<lang>.json`. */
export const bookendsSettingsSchema = z.object({
	toneGuidance: z.string().min(1),
	goodnightWords: z.array(z.string().min(1)).min(1),
	nextTimeWords: z.array(z.string().min(1)).min(1),
});
export type BookendsSettings = z.infer<typeof bookendsSettingsSchema>;

/** A tale is one episode; a book's episodes are first / middle / last. */
export function episodePosition(
	storyType: "tale" | "book",
	chapterNumber: number,
	chapterCount: number,
): EpisodePosition {
	if (storyType === "tale") {
		return "tale";
	}
	if (chapterCount <= 1 || chapterNumber >= chapterCount) {
		return "last";
	}
	return chapterNumber <= 1 ? "first" : "middle";
}

/** NFC, whitespace collapsed and trimmed; case and punctuation untouched. */
export function normalizeBookendText(text: string): string {
	return text.normalize("NFC").replace(/\s+/g, " ").trim();
}

export function normalizeBookends(text: BookendsText): BookendsText {
	return { intro: normalizeBookendText(text.intro), outro: normalizeBookendText(text.outro) };
}

/** sha256 (hex) over the normalized `{intro, outro}` — what an approval binds to. */
export function bookendsDigest(text: BookendsText): string {
	const normalized = normalizeBookends(text);
	return createHash("sha256")
		.update(JSON.stringify({ intro: normalized.intro, outro: normalized.outro }))
		.digest("hex");
}

export function wordCount(text: string): number {
	const words = normalizeBookendText(text).split(" ").filter(Boolean);
	return words.length;
}

function includesAny(text: string, needles: readonly string[]): boolean {
	const haystack = normalizeBookendText(text).toLowerCase();
	return needles.some((needle) => haystack.includes(needle.normalize("NFC").toLowerCase()));
}

/** A word of three or more letters written entirely in capitals. */
function shoutedWord(text: string): string | null {
	for (const word of text.normalize("NFC").split(/[^\p{L}]+/u)) {
		if ([...word].length >= 3 && word === word.toUpperCase() && word !== word.toLowerCase()) {
			return word;
		}
	}
	return null;
}

export type BookendsCheck = {
	/** Hard failures: approval is refused. */
	problems: string[];
	/** Soft warnings: printed, never blocking. */
	warnings: string[];
};

export function checkBookends(
	text: BookendsText,
	position: EpisodePosition,
	settings: BookendsSettings,
): BookendsCheck {
	const problems: string[] = [];
	const warnings: string[] = [];
	for (const [part, max] of [
		["intro", INTRO_MAX_WORDS],
		["outro", OUTRO_MAX_WORDS],
	] as const) {
		const words = wordCount(text[part]);
		if (words === 0) {
			problems.push(`the ${part} is empty`);
			continue;
		}
		if (words > max) {
			problems.push(`the ${part} has ${words} words, the limit is ${max}`);
		}
		if (text[part].includes("!!")) {
			problems.push(`the ${part} has "!!" — keep the tone calm`);
		}
		const shout = shoutedWord(text[part]);
		if (shout) {
			problems.push(`the ${part} shouts "${shout}" — no capital-letter words`);
		}
	}
	if (wordCount(text.outro) > 0) {
		if (!includesAny(text.outro, settings.goodnightWords)) {
			warnings.push(
				`the outro has no goodnight wording (${settings.goodnightWords.slice(0, 3).join(", ")}, …)`,
			);
		}
		if (
			(position === "first" || position === "middle") &&
			!includesAny(text.outro, settings.nextTimeWords)
		) {
			warnings.push(
				`the outro of a non-last episode has no "next time" wording (${settings.nextTimeWords.slice(0, 3).join(", ")}, …)`,
			);
		}
	}
	return { problems, warnings };
}

/** What the outro must do, by position — substituted into the prompt. */
export function outroGuidance(position: EpisodePosition): string {
	switch (position) {
		case "tale":
		case "last":
			return "Close the story gently and say goodnight. Do not mention a next episode.";
		case "first":
		case "middle":
			return "Give ONE calm line about what waits next time (no cliffhanger, no danger, no question the child must answer), then say goodnight.";
	}
}

export function positionLabel(position: EpisodePosition): string {
	switch (position) {
		case "tale":
			return "a single tale (one sitting, complete in itself)";
		case "first":
			return "the first episode of a book";
		case "middle":
			return "a middle episode of a book";
		case "last":
			return "the last episode of a book";
	}
}

/** Fill `{PLACEHOLDER}`s; an unfilled one is a bug, not output. */
export function fillBookendsPrompt(template: string, values: Record<string, string>): string {
	let prompt = template;
	for (const [name, value] of Object.entries(values)) {
		prompt = prompt.split(`{${name}}`).join(value);
	}
	const leftover = prompt.match(/\{[A-Z_]+\}/);
	if (leftover) {
		throw new Error(`bookends prompt has an unfilled placeholder ${leftover[0]}`);
	}
	return prompt;
}
