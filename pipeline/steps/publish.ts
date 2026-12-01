// The `publish` step (tasks 4.1–4.4):
//
//   gates (each refusal NAMES what is missing) →
//   D1 writes via the REST batch with manifest-predetermined ULIDs →
//   file placement (free → public + private, paid → private only; stale
//   public objects deleted when free_chapters shrinks; covers refuse
//   without approval) →
//   revalidation (the pinned cache tags through the Worker endpoint).
//
// `--dry-run` loads the same facts and evaluates the same gates, writing
// nothing (design decision 12) — that's the refusal demo, and how C21's
// Workflows move will preview a publish.
//
// Sitemap freshness rides the dynamic route: no publish-side work.

import { z } from "zod";
import { r2KeySchema } from "../../src/lib/audio/r2-key";
import { catalogTags, collectionTags, storyTags } from "../../src/lib/cache-tags";
import { isLang, type Lang } from "../../src/lib/languages";
import { evaluatePublishGates, type GateRefusal } from "../../src/lib/pipeline/publish-gates";
import { sectionPath } from "../../src/lib/sections";
import type { PipelineIo } from "../context";
import {
	ensureAudioAssetId,
	getItem,
	type Manifest,
	setStepState,
	upsertItem,
	writeManifest,
} from "../io/manifest";
import { revalidate } from "../io/revalidate";

const storyRowSchema = z.object({
	id: z.string(),
	type: z.string(),
	free_chapters: z.number(),
	status: z.string(),
	source_collection: z.string(),
});
const storyI18nRowSchema = z.object({
	edited_by: z.string().nullish(),
	about_md: z.string(),
	slug: z.string(),
	status: z.string(),
});
const chapterRowSchema = z.object({
	number: z.number(),
	chapter_i18n_id: z.string(),
	similarity_flag: z.number(),
	text_md: z.string(),
});
const restrictionRowSchema = z.object({ restricted_until: z.number() });
const audioVersionRowSchema = z.object({ max_version: z.number().nullish() });
const collectionRowSchema = z.object({ collection_id: z.string() });
const memberRowSchema = z.object({ story_id: z.string() });

export type PublishOptions = {
	lang: string;
	editedBy: string | null;
	approvedBy: string | null;
	allowOutOfRange: boolean;
	dryRun: boolean;
};

export type PublishResult = {
	gates: GateRefusal[];
	refused: boolean;
	mode: "audio" | "text-only";
	assetRows: Array<{
		chapterNumber: number;
		version: number;
		r2Key: string;
		bytes: number;
		durationS: number;
		lufs: number | null;
	}>;
	purgedTags: string[];
	purgedPaths: string[];
};

/** The upload guard (content-pipeline "Cover approval"): covers refuse. */
export async function uploadPublished(
	io: PipelineIo,
	key: string,
	body: Uint8Array<ArrayBuffer>,
	contentType: string,
	context: { coverApproved: boolean },
): Promise<void> {
	r2KeySchema.parse(key);
	if (key.startsWith("covers/") && !context.coverApproved) {
		throw new Error(
			`upload refused: "${key}" is a cover and no cover approval is recorded (content-pipeline "Cover approval")`,
		);
	}
	await io.publicStore.put(key, body, contentType);
}

export async function runPublish(
	io: PipelineIo,
	manifest: Manifest,
	options: PublishOptions,
): Promise<PublishResult> {
	const now = Date.now();
	const lang = options.lang === "" ? manifest.lang : options.lang;

	// Enablement precondition (found publishing the German version,
	// 2026-12-01): a language that is not an ENABLED site language cannot
	// build its public addresses (sectionPath has no section words) — the
	// publish crashes mid-write instead of refusing. Fail loudly BEFORE any
	// write; enabling the language is the site change that unblocks this.
	if (!isLang(lang)) {
		throw new Error(
			`cannot publish "${lang}" — it is not an enabled site language (ENABLED_LANGUAGES in src/lib/languages.ts). Enable the language on the site first, then publish.`,
		);
	}

	// --- Load the facts the gates judge ------------------------------------
	const [story] = await io.d1.rows(
		{
			sql: "SELECT id, type, free_chapters, status, source_collection FROM stories WHERE id = ?",
			params: [manifest.storyId],
		},
		storyRowSchema,
	);
	if (!story) {
		throw new Error(`story ${manifest.storyId} has no master row — run source first`);
	}
	const [i18n] = await io.d1.rows(
		{
			sql: "SELECT edited_by, about_md, slug, status FROM story_i18n WHERE story_id = ? AND lang = ?",
			params: [manifest.storyId, lang],
		},
		storyI18nRowSchema,
	);
	if (!i18n) {
		throw new Error(`no story_i18n row for ${lang} — run retell (or localize --apply) first`);
	}
	const chapters = await io.d1.rows(
		{
			sql: `SELECT c.number AS number, ci.id AS chapter_i18n_id, ci.similarity_flag AS similarity_flag, ci.text_md AS text_md
				FROM chapters c JOIN chapter_i18n ci ON ci.chapter_id = c.id AND ci.lang = ?
				WHERE c.story_id = ? ORDER BY c.number`,
			params: [lang, manifest.storyId],
		},
		chapterRowSchema,
	);
	const [restriction] = await io.d1.rows(
		{
			sql: "SELECT restricted_until FROM story_restrictions WHERE story_id = ? AND lang = ?",
			params: [manifest.storyId, lang],
		},
		restrictionRowSchema,
	);
	const [english] = await io.d1.rows(
		{
			sql: "SELECT edited_by FROM story_i18n WHERE story_id = ? AND lang = ?",
			params: [manifest.storyId, manifest.originLang],
		},
		z.object({ edited_by: z.string().nullish() }),
	);

	// The audio side: qa-passed chapters become publishable assets.
	const audioFacts: Array<{ chapterNumber: number; qaPassed: boolean; approvedBy: string | null }> =
		[];
	for (const chapter of chapters) {
		const qa = getItem(manifest, `qa:ch${chapter.number}`);
		if (qa?.status === "done" || qa?.status === "failed") {
			audioFacts.push({
				chapterNumber: chapter.number,
				qaPassed: qa.status === "done",
				approvedBy: options.approvedBy,
			});
		}
	}

	const refusals = evaluatePublishGates({
		storySlug: manifest.storySlug,
		lang,
		aboutMd: i18n.about_md,
		editedBy: options.editedBy ?? i18n.edited_by ?? null,
		englishEditedBy: english?.edited_by ?? null,
		restrictedUntil: restriction?.restricted_until ?? null,
		nowMs: now,
		sourceRecorded: getItem(manifest, "source:artifact")?.status === "done",
		chapters: chapters.map((chapter) => ({
			chapterNumber: chapter.number,
			text: chapter.text_md,
			similarityFlag: chapter.similarity_flag === 1,
			recap: null,
		})),
		storyKind: story.type === "book" ? "book" : "tale",
		lengthOverride: options.allowOutOfRange || manifest.overrides.length,
		audio: audioFacts.length > 0 ? audioFacts : null,
	});

	if (refusals.length > 0) {
		if (!options.dryRun) {
			// Record the block on the manifest so `status` reports it too.
			const blocked = upsertItem(manifest, "publish:gate", {
				status: "failed",
				inputHash: `gates:${now}`,
				error: refusals.map((refusal) => `${refusal.gate}: ${refusal.detail}`).join(" | "),
			});
			await writeManifest(
				io.state,
				setStepState(blocked, "publish", {
					done: false,
					blocked: refusals.map((r) => r.gate).join(", "),
				}),
			);
		}
		return {
			gates: refusals,
			refused: true,
			mode: "text-only",
			assetRows: [],
			purgedTags: [],
			purgedPaths: [],
		};
	}

	// --- Gates passed: the writes ------------------------------------------
	const editedBy = options.editedBy ?? i18n.edited_by ?? null;
	if (options.dryRun) {
		return {
			gates: [],
			refused: false,
			mode: audioFacts.length > 0 ? "audio" : "text-only",
			assetRows: [],
			purgedTags: [],
			purgedPaths: [],
		};
	}

	// Manifest length override is recorded when the flag is used.
	if (options.allowOutOfRange && !manifest.overrides.length) {
		manifest.overrides.length = true;
	}

	// 1. The master + language version become published.
	await io.d1.execute([
		{
			sql: "UPDATE stories SET status = 'published', updated_at = ? WHERE id = ?",
			params: [now, manifest.storyId],
		},
		{
			sql: "UPDATE story_i18n SET status = 'published', edited_by = COALESCE(?, edited_by) WHERE story_id = ? AND lang = ?",
			params: [editedBy, manifest.storyId, lang],
		},
		...chapters.map((chapter) => ({
			sql: "UPDATE chapter_i18n SET status = 'published' WHERE id = ?",
			params: [chapter.chapter_i18n_id],
		})),
	]);

	// 2. The audio assets: one ready row per qa-passed chapter (next
	//    version, predetermined id, full provenance).
	const assetRows: PublishResult["assetRows"] = [];
	const assetStatements: Array<{ sql: string; params: Array<string | number | null> }> = [];
	for (const chapter of chapters) {
		const qa = getItem(manifest, `qa:ch${chapter.number}`);
		if (qa?.status !== "done" || !qa.output) {
			continue;
		}
		const master = getItem(manifest, `master:ch${chapter.number}`);
		const masterKey = String(master?.output?.masterKey ?? "");
		// Idempotent versioning (the design's "re-runs converge"): publishing
		// the SAME master again rewrites the SAME asset row — the version this
		// manifest last published for the chapter, while its master key is
		// unchanged. Only a genuinely new master takes the next version.
		const publishDone = getItem(manifest, "publish:done");
		const previousAssetRows =
			(publishDone?.output?.assetRows as PublishResult["assetRows"] | undefined) ?? [];
		const previousMasterKeys =
			(publishDone?.output?.masterKeys as Record<string, string> | undefined) ?? {};
		const priorForChapter = previousAssetRows.find((row) => row.chapterNumber === chapter.number);
		const priorVersion =
			priorForChapter && previousMasterKeys[String(chapter.number)] === masterKey
				? priorForChapter.version
				: null;
		const [maxRow] = await io.d1.rows(
			{
				sql: "SELECT MAX(version) AS max_version FROM audio_assets WHERE chapter_i18n_id = ?",
				params: [chapter.chapter_i18n_id],
			},
			audioVersionRowSchema,
		);
		const version = priorVersion ?? (maxRow?.max_version ?? 0) + 1;
		const assetId = ensureAudioAssetId(manifest.rowIds, chapter.number, version);
		const r2Key = `${lang}/${i18n.slug}/ch${chapter.number}-v${version}.mp3`;
		const finalLufs = typeof qa.output.finalLufs === "number" ? qa.output.finalLufs : null;
		const finalTruePeak =
			typeof qa.output.finalTruePeakDbtp === "number" ? qa.output.finalTruePeakDbtp : null;
		const finalDurationS =
			typeof qa.output.finalDurationS === "number" ? Math.round(qa.output.finalDurationS) : 0;
		const scriptItem = getItem(manifest, `script:ch${chapter.number}`);
		const timings = master?.output?.timings ?? [];
		// The summed production cost of THIS asset: script + every voice
		// segment that produced it (the line-mode items; comparison
		// experiments like a dialogue run keep their costs in the manifest,
		// not on the asset) + master + qa.
		let totalCost =
			(qa.costMicrosUsd ?? 0) + (master?.costMicrosUsd ?? 0) + (scriptItem?.costMicrosUsd ?? 0);
		for (const [key, item] of Object.entries(manifest.items)) {
			if (key.startsWith(`voice:ch${chapter.number}:line:`) && item.status === "done") {
				totalCost += item.costMicrosUsd ?? 0;
			}
		}
		assetStatements.push({
			sql: `INSERT INTO audio_assets (id, chapter_i18n_id, version, status, r2_key, bytes, duration_s, content_type, lufs, provider, model, timings_json, cost_micros_usd, approved_by, approved_at)
				VALUES (?, ?, ?, 'ready', ?, ?, ?, 'audio/mpeg', ?, 'elevenlabs', ?, ?, ?, ?, ?)
				ON CONFLICT (id) DO UPDATE SET
					status = 'ready', r2_key = excluded.r2_key, bytes = excluded.bytes,
					duration_s = excluded.duration_s, lufs = excluded.lufs, provider = excluded.provider,
					model = excluded.model, timings_json = excluded.timings_json,
					cost_micros_usd = excluded.cost_micros_usd, approved_by = excluded.approved_by,
					approved_at = excluded.approved_at`,
			params: [
				assetId,
				chapter.chapter_i18n_id,
				version,
				r2Key,
				Number(master?.output?.bytes ?? 0),
				finalDurationS,
				finalLufs,
				String(io.config.ELEVENLABS_MODEL || "eleven_multilingual_v2"),
				JSON.stringify({ lines: timings, truePeakDbtp: finalTruePeak }),
				totalCost > 0 ? totalCost : null,
				options.approvedBy,
				options.approvedBy ? now : null,
			],
		});
		assetRows.push({
			chapterNumber: chapter.number,
			version,
			r2Key,
			bytes: Number(master?.output?.bytes ?? 0),
			durationS: finalDurationS,
			lufs: finalLufs,
		});
	}
	if (assetStatements.length > 0) {
		await io.d1.execute(assetStatements);
	}

	// 3. Files: the master placed per placement(). Paid chapters keep the
	//    private copy only (audio-delivery "Private storage").
	for (const asset of assetRows) {
		const master = getItem(manifest, `master:ch${asset.chapterNumber}`);
		const masterKey = String(master?.output?.masterKey ?? "");
		if (!masterKey) {
			continue;
		}
		const bytes = await io.privateStore.get(masterKey);
		const isFree = asset.chapterNumber <= story.free_chapters;
		if (isFree) {
			// The published address of a free chapter: the PUBLIC bucket (the
			// stream redirect points here). Private keeps its retained copy.
			await uploadPublished(io, asset.r2Key, bytes, "audio/mpeg", { coverApproved: false });
			await io.privateStore.put(asset.r2Key, bytes, "audio/mpeg");
		} else {
			await io.privateStore.put(asset.r2Key, bytes, "audio/mpeg");
			// free_chapters shrunk? Delete this chapter's stale public objects.
			const stale = await io.publicStore.listKeys(`${lang}/${i18n.slug}/`);
			for (const key of stale) {
				if (new RegExp(`^${lang}/${i18n.slug}/ch${asset.chapterNumber}-v\\d+\\.mp3$`).test(key)) {
					await io.publicStore.delete(key);
				}
			}
		}
	}

	// 4. Revalidation: the pinned tags + this language version's paths. The
	//    collection hubs that list this story get their member tags purged
	//    (src/lib/cache-tags.ts is the contract both sides import).
	const memberRows = await io.d1.rows(
		{
			sql: "SELECT collection_id FROM story_collections WHERE story_id = ?",
			params: [manifest.storyId],
		},
		collectionRowSchema,
	);
	const tags = new Set<string>([...storyTags(manifest.storyId, lang), ...catalogTags(lang)]);
	// Section words are language-configured; enabled languages only (de arrives
	// with C17) — an unconfigured language would fail loudly here, which is right.
	const storyPath = sectionPath(lang as Lang, "stories");
	const paths = new Set<string>([`${storyPath}/${i18n.slug}`]);
	// Episode pages share the story tag but get their own immediate purge.
	for (const chapter of chapters) {
		paths.add(`${storyPath}/${i18n.slug}/${chapter.number}`);
	}
	for (const { collection_id } of memberRows) {
		const members = await io.d1.rows(
			{
				sql: "SELECT story_id FROM story_collections WHERE collection_id = ?",
				params: [collection_id],
			},
			memberRowSchema,
		);
		for (const tag of collectionTags(
			lang,
			members.map((member) => member.story_id),
		)) {
			tags.add(tag);
		}
	}
	await revalidate(
		{
			siteOrigin: io.config.resolved.siteOrigin,
			revalidateToken: io.config.resolved.revalidateToken,
		},
		{ tags: [...tags], paths: [...paths] },
	);

	// 5. State: publish done (with the master keys for version idempotency).
	let updated = upsertItem(manifest, "publish:done", {
		status: "done",
		inputHash: `publish:${now}`,
		output: {
			lang,
			assetRows,
			masterKeys: Object.fromEntries(
				assetRows.map((asset) => [
					String(asset.chapterNumber),
					String(getItem(manifest, `master:ch${asset.chapterNumber}`)?.output?.masterKey ?? ""),
				]),
			),
		},
	});
	updated = setStepState(updated, "publish", { done: true });
	updated.lang = lang;
	await writeManifest(io.state, updated);

	return {
		gates: [],
		refused: false,
		mode: assetRows.length > 0 ? "audio" : "text-only",
		assetRows,
		purgedTags: [...tags],
		purgedPaths: [...paths],
	};
}
