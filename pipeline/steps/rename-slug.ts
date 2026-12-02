// `pnpm pipeline rename-slug <old> <new> --lang <lang>` — give an existing
// language version its own address slug (localization spec "Localized,
// stable slugs"; fix-site-review-findings task 1.2). Used once, before launch,
// to replace the English slugs the first German versions were created with.
//
// Order matters, so a failure at any point leaves the site consistent:
//   1. copy every cover object of the old slug to the new slug's key in the
//      PUBLIC bucket (the cover URL is derived from the slug at read time);
//   2. UPDATE story_i18n.slug (the page address moves here);
//   3. purge the caches (story, catalog) so the new address renders;
//   4. only then delete the old cover objects.
// A re-run after a failure is safe: copies overwrite, the UPDATE matches by
// (lang, old slug) and is a no-op when already renamed.
//
// Audio keys are NOT touched: audio_assets.r2_key is an opaque stored string
// and keeps its original path. Not for use after launch — a slug change on an
// indexed page needs a permanent redirect, which this step does not create.

import { z } from "zod";
import { catalogTags, storyTags } from "../../src/lib/cache-tags";
import type { PipelineIo } from "../context";
import { assertSlug } from "../env";
import { revalidate } from "../io/revalidate";

const rowSchema = z.object({ story_id: z.string(), status: z.string() });

export type RenameSlugResult = {
	storyId: string;
	copiedCovers: string[];
	alreadyRenamed: boolean;
};

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The cover keys of exactly one slug (never a longer slug sharing its prefix). */
export function coverKeysFor(keys: readonly string[], lang: string, slug: string): string[] {
	const pattern = new RegExp(
		`^covers/${escapeRegExp(lang)}/${escapeRegExp(slug)}(?:-e\\d{2,3})?-(?:512\\.webp|768\\.webp|1200\\.webp|1400\\.jpg|og\\.jpg)$`,
	);
	return keys.filter((key) => pattern.test(key));
}

export async function runRenameSlug(
	io: PipelineIo,
	input: { lang: string; oldSlug: string; newSlug: string; dryRun?: boolean },
): Promise<RenameSlugResult> {
	const { lang } = input;
	const oldSlug = assertSlug(input.oldSlug);
	const newSlug = assertSlug(input.newSlug);
	if (oldSlug === newSlug) {
		throw new Error("the old and new slug are the same");
	}

	const current = await io.d1.rows(
		{
			sql: "SELECT story_id, status FROM story_i18n WHERE lang = ? AND slug = ?",
			params: [lang, oldSlug],
		},
		rowSchema,
	);
	const taken = await io.d1.rows(
		{
			sql: "SELECT story_id, status FROM story_i18n WHERE lang = ? AND slug = ?",
			params: [lang, newSlug],
		},
		rowSchema,
	);
	const existing = current[0];
	if (!existing) {
		if (taken.length === 1) {
			// Already renamed on an earlier run: finish only what is left over.
			return { storyId: taken[0]?.story_id ?? "", copiedCovers: [], alreadyRenamed: true };
		}
		throw new Error(`no ${lang} version with slug "${oldSlug}"`);
	}
	if (taken.length > 0) {
		throw new Error(`the ${lang} slug "${newSlug}" is already used by another story`);
	}

	const oldKeys = coverKeysFor(await io.publicStore.listKeys(`covers/${lang}/`), lang, oldSlug);
	const copied: string[] = [];
	if (input.dryRun) {
		return {
			storyId: existing.story_id,
			copiedCovers: oldKeys.map((key) => key.replace(`/${oldSlug}`, `/${newSlug}`)),
			alreadyRenamed: false,
		};
	}

	// 1. Copy covers first — the new address must never point at missing images.
	for (const oldKey of oldKeys) {
		const newKey = oldKey.replace(`covers/${lang}/${oldSlug}`, `covers/${lang}/${newSlug}`);
		const head = await io.publicStore.head(oldKey);
		const body = await io.publicStore.get(oldKey);
		await io.publicStore.put(newKey, body, head?.contentType);
		copied.push(newKey);
	}

	// 2. Move the address.
	await io.d1.execute({
		sql: "UPDATE story_i18n SET slug = ? WHERE lang = ? AND slug = ?",
		params: [newSlug, lang, oldSlug],
	});

	// 3. Purge: the story pages and the listings that link to it.
	const { revalidateToken, siteOrigin } = io.config.resolved;
	if (revalidateToken && siteOrigin) {
		await revalidate(
			{ siteOrigin, revalidateToken },
			{
				tags: [...storyTags(existing.story_id, lang), ...catalogTags(lang)],
				paths: [],
			},
		);
	}

	// 4. Old covers last.
	for (const oldKey of oldKeys) {
		await io.publicStore.delete(oldKey);
	}
	return { storyId: existing.story_id, copiedCovers: copied, alreadyRenamed: false };
}
