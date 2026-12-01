// Episode recaps (editorial-format "Episode shape": every book episode after
// the first opens with a one-sentence recap). The retell/localize drafts carry
// the recap as an explicit field; D1 has no recap column, so:
//
// - apply COMPOSES the stored episode text as `recap + blank line + text`, so
//   the page and the speaker script (which reads text_md) both open with it;
// - apply RECORDS the recaps per (story, language) in the state store, so the
//   publish gate can check presence without heuristics on the text.
//
// Publish passes a chapter's recap to the gate only when the stored text
// actually opens with it — a recorded recap that never reached the page is
// not a recap.

import { z } from "zod";
import { recapRequired } from "../../src/lib/pipeline/editorial";
import type { StateStore } from "./store";

const recapsSchema = z.record(z.string(), z.string());
export type Recaps = Record<string, string>;

/** The state-store key of a story-language's recorded recaps. */
export function recapsKey(slug: string, lang: string): string {
	return `pipeline/${slug}/${lang}/recaps.json`;
}

/** The recorded recaps (chapter number → recap sentence); {} when none. */
export async function readRecaps(store: StateStore, slug: string, lang: string): Promise<Recaps> {
	const contents = await store.read(recapsKey(slug, lang));
	if (contents === null) {
		return {};
	}
	return recapsSchema.parse(JSON.parse(contents));
}

/** Record the recaps of an applied draft (replaces the previous record). */
export async function writeRecaps(
	store: StateStore,
	slug: string,
	lang: string,
	chapters: ReadonlyArray<{ number: number; recap: string | null }>,
): Promise<Recaps> {
	const recaps: Recaps = {};
	for (const chapter of chapters) {
		const recap = normalizedRecap(chapter.number, chapter.recap);
		if (recap !== null) {
			recaps[String(chapter.number)] = recap;
		}
	}
	await store.write(recapsKey(slug, lang), JSON.stringify(recaps, null, "\t"));
	return recaps;
}

/** A chapter's recap as stored: trimmed, null when empty or not required. */
export function normalizedRecap(
	chapterNumber: number,
	recap: string | null | undefined,
): string | null {
	if (!recapRequired(chapterNumber)) {
		return null;
	}
	const trimmed = recap?.trim() ?? "";
	return trimmed.length > 0 ? trimmed : null;
}

/** The stored episode text: the recap (episodes 2+) opens it. */
export function composeChapterText(
	chapterNumber: number,
	recap: string | null | undefined,
	text: string,
): string {
	const normalized = normalizedRecap(chapterNumber, recap);
	return normalized === null ? text : `${normalized}\n\n${text}`;
}

/** Split a stored text back into recap + body (localize's source input). */
export function splitChapterText(
	storedText: string,
	recap: string | null | undefined,
): { recap: string | null; text: string } {
	const trimmed = recap?.trim() ?? "";
	if (trimmed.length > 0 && storedText.startsWith(trimmed)) {
		return { recap: trimmed, text: storedText.slice(trimmed.length).replace(/^\s+/, "") };
	}
	return { recap: null, text: storedText };
}

/**
 * The recap the publish gate sees: the recorded recap when the stored text
 * opens with it, else null (the gate then names the missing recap).
 */
export function recapForGate(
	recaps: Recaps,
	chapterNumber: number,
	storedText: string | null,
): string | null {
	const recap = recaps[String(chapterNumber)];
	if (!recap || storedText === null) {
		return null;
	}
	return storedText.startsWith(recap) ? recap : null;
}
