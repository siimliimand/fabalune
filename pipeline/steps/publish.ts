// The `publish` step (tasks 4.1–4.4; hardened by harden-review-findings):
//
//   enabled language + revalidate config (before anything) →
//   gates (each refusal NAMES what is missing; QA bound to the master digest;
//   recaps from the recorded retell/localize drafts) →
//   asset plan persisted (versions bound to the master digest) →
//   file placement FIRST (tale or free book chapter → public + private, paid
//   → private only; covers refuse without approval) →
//   D1 writes (audio rows, then the version's status: `published` with a
//   recorded reviewer sign-off, otherwise `beta`) →
//   stale public objects deleted when free_chapters shrinks →
//   revalidation (the pinned cache tags through the Worker endpoint).
//
// `--dry-run` loads the same facts and evaluates the same gates, writing
// nothing (design decision 12) — that's the refusal demo, and how C21's
// Workflows move will preview a publish.
//
// Sitemap freshness rides the dynamic route: no publish-side work.
//
// Bookends (add-audio-bookends): an audio chapter publishes only with a
// current bookend approval that the master's audio speaks (chain v6) — the
// `bookends` gate refuses otherwise. Timings carry `kind` (intro / line /
// outro, offsets already include the intro) and the cost includes the
// bookend TTS.

import { z } from "zod";
import { r2KeySchema } from "../../src/lib/audio/r2-key";
import { catalogTags, collectionTags, storyTags } from "../../src/lib/cache-tags";
import { isLang, type Lang } from "../../src/lib/languages";
import { isMusicKey } from "../../src/lib/pipeline/music";
import { placement } from "../../src/lib/pipeline/placement";
import { evaluatePublishGates, type GateRefusal } from "../../src/lib/pipeline/publish-gates";
import { isCoverKey } from "../../src/lib/player/artwork";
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
import { readRecaps, recapForGate } from "../io/recaps";
import { revalidate } from "../io/revalidate";
import { readApprovedBookends } from "./bookends";
import { markCoverPublished, placeCover } from "./cover";
import { masterVoiceItems, sha256Hex } from "./master";
import { BOOKEND_KINDS, bookendTextDigest, bookendVoiceItemKey } from "./voice";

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
	reviewed_by: z.string().nullish(),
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
	/**
	 * The native reviewer's sign-off (localization "Review before indexing").
	 * Recorded as reviewed_by/reviewed_at; the version publishes as
	 * `published` (indexable). Without it — and without an earlier recorded
	 * review — the version publishes as `beta` (noindex, beta label, out of
	 * sitemaps/feeds/alternates).
	 */
	reviewedBy?: string | null;
	allowOutOfRange: boolean;
	dryRun: boolean;
};

export type PublishResult = {
	gates: GateRefusal[];
	refused: boolean;
	mode: "audio" | "text-only";
	/** The language version's resulting status. */
	versionStatus: "published" | "beta";
	/** Whether a reviewer sign-off is recorded (new or kept). */
	reviewedBy: string | null;
	/** Chapters mastered but without a QA verdict: published text-only. */
	pendingAudioChapters: number[];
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

/**
 * The upload guard (content-pipeline "Cover approval"): a cover key must be
 * a documented cover key AND carry a recorded approval (add-story-covers
 * decision 7 passes the approval matching the image's sha256); a music key
 * must be the documented bedtime-loop key; every other key must be a
 * narration key.
 */
export async function uploadPublished(
	io: PipelineIo,
	key: string,
	body: Uint8Array<ArrayBuffer>,
	contentType: string,
	context: { coverApproved: boolean },
): Promise<void> {
	if (key.startsWith("covers/")) {
		if (!isCoverKey(key)) {
			throw new Error(`upload refused: "${key}" is not a documented cover key`);
		}
	} else if (key.startsWith("music/")) {
		// The bedtime loop (`pnpm pipeline music`): only the documented key.
		if (!isMusicKey(key)) {
			throw new Error(`upload refused: "${key}" is not a documented music key`);
		}
	} else {
		r2KeySchema.parse(key);
	}
	if (key.startsWith("covers/") && !context.coverApproved) {
		throw new Error(
			`upload refused: "${key}" is a cover and no cover approval is recorded (content-pipeline "Cover approval")`,
		);
	}
	await io.publicStore.put(key, body, contentType);
}

/** One chapter's planned asset version, bound to the master digest. */
type PlannedVersions = Record<string, { version: number; masterDigest: string }>;

function plannedVersions(manifest: Manifest, itemKey: string, lang: string): PlannedVersions {
	const output = getItem(manifest, itemKey)?.output;
	if (!output || output.lang !== lang) {
		return {};
	}
	return (output.versions as PlannedVersions | undefined) ?? {};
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
	// Configuration first: a publish that cannot revalidate must not write.
	if (!options.dryRun) {
		const { revalidateToken, siteOrigin } = io.config.resolved;
		if (!revalidateToken || !siteOrigin) {
			throw new Error(
				`.env.pipeline is missing REVALIDATE_TOKEN_${io.config.resolved.env.toUpperCase()}${siteOrigin ? "" : " / SITE_ORIGIN"} — publish checks this before any upload or D1 write`,
			);
		}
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
			sql: "SELECT edited_by, about_md, slug, status, reviewed_by FROM story_i18n WHERE story_id = ? AND lang = ?",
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
	const recaps = await readRecaps(io.state, manifest.storySlug, lang);

	// The audio side: QA verdicts bound to the CURRENT master's content
	// digest. A verdict on other bytes (re-master after qa, or a qa from
	// before the binding) is stale and refuses.
	const audioFacts: Array<{
		chapterNumber: number;
		qaPassed: boolean;
		qaStale: boolean;
		approvedBy: string | null;
	}> = [];
	const pendingAudioChapters: number[] = [];
	for (const chapter of chapters) {
		const qa = getItem(manifest, `qa:ch${chapter.number}`);
		const master = getItem(manifest, `master:ch${chapter.number}`);
		if (qa?.status === "done" || qa?.status === "failed") {
			const masterDigest = master?.output?.masterDigest;
			const qaDigest = qa.output?.masterDigest;
			const qaStale =
				qa.status === "done" &&
				(typeof masterDigest !== "string" || masterDigest === "" || qaDigest !== masterDigest);
			audioFacts.push({
				chapterNumber: chapter.number,
				qaPassed: qa.status === "done",
				qaStale,
				approvedBy: options.approvedBy,
			});
		} else if (master?.status === "done") {
			pendingAudioChapters.push(chapter.number);
		}
	}

	// The bookend gate (add-audio-bookends): every chapter whose audio would
	// publish needs a CURRENT approval, and the master must speak exactly it
	// (chain v6 records the bookend text digests). A refusal
	// names the command that fixes it.
	const bookendRefusals: GateRefusal[] = [];
	for (const fact of audioFacts) {
		if (!fact.qaPassed || fact.qaStale) {
			continue;
		}
		const n = fact.chapterNumber;
		const lookup = await readApprovedBookends(io, manifest, n);
		if (!lookup.ok) {
			bookendRefusals.push({ gate: "bookends", detail: lookup.reason });
			continue;
		}
		const masterOutput = getItem(manifest, `master:ch${n}`)?.output;
		const recorded = masterOutput?.bookends as
			| { intro?: { textSha256?: unknown }; outro?: { textSha256?: unknown } }
			| undefined;
		if (!recorded) {
			bookendRefusals.push({
				gate: "bookends",
				detail: `episode ${n}'s master has no intro/outro (mastered before bookends) — run voice, master and qa again`,
			});
			continue;
		}
		const stale = BOOKEND_KINDS.filter(
			(kind) => recorded[kind]?.textSha256 !== bookendTextDigest(lookup.bookends[kind]),
		);
		if (stale.length > 0) {
			bookendRefusals.push({
				gate: "bookends",
				detail: `episode ${n}'s ${stale.join(" and ")} changed since the master — run voice (only the bookends render), master and qa again`,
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
			recap: recapForGate(recaps, chapter.number, chapter.text_md),
		})),
		storyKind: story.type === "book" ? "book" : "tale",
		lengthOverride: options.allowOutOfRange || manifest.overrides.length,
		audio: audioFacts.length > 0 ? audioFacts : null,
	});
	refusals.push(...bookendRefusals);

	// The reviewer rule (localization "Review before indexing" / "Beta
	// versions"): a version is `published` (indexable) only with a recorded
	// native-reviewer sign-off — this run's --reviewed-by, or one recorded
	// earlier (a re-publish without the flag never downgrades a reviewed
	// version). Everything else publishes as `beta`. The rule applies to
	// EVERY language, the origin language included: the spec names no
	// exception (EN is "owner-reviewed" — the owner passes --reviewed-by).
	const newReviewer = options.reviewedBy?.trim() ? options.reviewedBy.trim() : null;
	const keptReviewer = i18n.reviewed_by?.trim() ? i18n.reviewed_by.trim() : null;
	const reviewedBy = newReviewer ?? keptReviewer;
	const versionStatus: "published" | "beta" = reviewedBy ? "published" : "beta";

	const base = {
		versionStatus,
		reviewedBy,
		pendingAudioChapters,
		assetRows: [] as PublishResult["assetRows"],
		purgedTags: [] as string[],
		purgedPaths: [] as string[],
	};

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
		return { ...base, gates: refusals, refused: true, mode: "text-only" };
	}

	// --- Gates passed ------------------------------------------------------
	const editedBy = options.editedBy ?? i18n.edited_by ?? null;
	if (options.dryRun) {
		return {
			...base,
			gates: [],
			refused: false,
			mode: audioFacts.length > 0 ? "audio" : "text-only",
		};
	}

	let working = structuredClone(manifest);
	// Manifest length override is recorded when the flag is used.
	if (options.allowOutOfRange && !working.overrides.length) {
		working.overrides.length = true;
	}

	// 1. Plan the audio assets: one row per qa-passed chapter. The version is
	//    bound to the MASTER DIGEST: the same bytes reuse the version they
	//    were planned/published under (re-runs converge, even after a partial
	//    failure); new bytes take the next version, so the public/private
	//    object key changes and no cache serves the old audio.
	const lastPlan = plannedVersions(working, "publish:plan", lang);
	const lastDone = plannedVersions(working, "publish:done", lang);
	const plan: PlannedVersions = {};
	type PlannedAsset = PublishResult["assetRows"][number] & {
		assetId: string;
		chapterI18nId: string;
		masterKey: string;
		masterDigest: string;
		finalTruePeak: number | null;
		timings: unknown;
		model: string;
		totalCost: number;
	};
	const planned: PlannedAsset[] = [];
	for (const chapter of chapters) {
		const qa = getItem(working, `qa:ch${chapter.number}`);
		if (qa?.status !== "done" || !qa.output) {
			continue;
		}
		const master = getItem(working, `master:ch${chapter.number}`);
		const masterKey = String(master?.output?.masterKey ?? "");
		const masterDigest = String(master?.output?.masterDigest ?? "");
		const prior = [lastPlan[String(chapter.number)], lastDone[String(chapter.number)]].find(
			(entry) => entry !== undefined && entry.masterDigest === masterDigest,
		);
		let version = prior?.version;
		if (version === undefined) {
			const [maxRow] = await io.d1.rows(
				{
					sql: "SELECT MAX(version) AS max_version FROM audio_assets WHERE chapter_i18n_id = ?",
					params: [chapter.chapter_i18n_id],
				},
				audioVersionRowSchema,
			);
			// Never below a version this manifest already planned (a planned
			// upload whose D1 row never landed still owns its key).
			const plannedMax = Math.max(
				0,
				...[lastPlan[String(chapter.number)], lastDone[String(chapter.number)]]
					.filter((entry) => entry !== undefined)
					.map((entry) => entry.version),
			);
			version = Math.max(maxRow?.max_version ?? 0, plannedMax) + 1;
		}
		plan[String(chapter.number)] = { version, masterDigest };
		const assetId = ensureAudioAssetId(working.rowIds, chapter.number, version);
		const r2Key = `${lang}/${i18n.slug}/ch${chapter.number}-v${version}.mp3`;
		const finalLufs = typeof qa.output.finalLufs === "number" ? qa.output.finalLufs : null;
		const finalTruePeak =
			typeof qa.output.finalTruePeakDbtp === "number" ? qa.output.finalTruePeakDbtp : null;
		const finalDurationS =
			typeof qa.output.finalDurationS === "number" ? Math.round(qa.output.finalDurationS) : 0;
		const scriptItem = getItem(working, `script:ch${chapter.number}`);
		// The summed production cost of THIS asset: script + the voice items
		// the master was actually built from (line OR dialogue mode — the
		// same selection master applies) + the bookend TTS + master + qa. The
		// recorded model is the one that rendered the story items.
		const voice = masterVoiceItems(working, chapter.number);
		let totalCost =
			(qa.costMicrosUsd ?? 0) + (master?.costMicrosUsd ?? 0) + (scriptItem?.costMicrosUsd ?? 0);
		let recordedModel: string | null = null;
		for (const key of voice.keys) {
			const item = getItem(working, key);
			totalCost += item?.costMicrosUsd ?? 0;
			if (recordedModel === null && typeof item?.output?.model === "string") {
				recordedModel = item.output.model;
			}
		}
		for (const kind of BOOKEND_KINDS) {
			totalCost += getItem(working, bookendVoiceItemKey(chapter.number, kind))?.costMicrosUsd ?? 0;
		}
		const model =
			recordedModel ??
			(voice.mode === "dialogue"
				? io.config.ELEVENLABS_DIALOGUE_MODEL || "eleven_v4"
				: io.config.ELEVENLABS_MODEL || "eleven_v4");
		planned.push({
			chapterNumber: chapter.number,
			version,
			r2Key,
			bytes: Number(master?.output?.bytes ?? 0),
			durationS: finalDurationS,
			lufs: finalLufs,
			assetId,
			chapterI18nId: chapter.chapter_i18n_id,
			masterKey,
			masterDigest,
			finalTruePeak,
			timings: master?.output?.timings ?? [],
			model,
			totalCost,
		});
	}
	// Persist the plan (and the predetermined asset ids) BEFORE any write.
	working = upsertItem(working, "publish:plan", {
		status: "done",
		inputHash: `plan:${now}`,
		output: { lang, versions: plan },
	});
	await writeManifest(io.state, working);

	// 2. Files FIRST: every object is in place before D1 points at it. Tales
	//    are always free (access-model); a book chapter is free when within
	//    free_chapters. Free → public + private copy; paid → private only.
	const storyKind = story.type === "book" ? "book" : "tale";
	for (const asset of planned) {
		if (!asset.masterKey) {
			throw new Error(`chapter ${asset.chapterNumber} has no master key — re-run master`);
		}
		const bytes = await io.privateStore.get(asset.masterKey);
		if (sha256Hex(bytes) !== asset.masterDigest) {
			throw new Error(
				`the stored master for chapter ${asset.chapterNumber} changed since master/qa recorded it (digest mismatch) — re-run master and qa`,
			);
		}
		if (placement(story.free_chapters, asset.chapterNumber, storyKind) === "public+private") {
			await uploadPublished(io, asset.r2Key, bytes, "audio/mpeg", { coverApproved: false });
		}
		await io.privateStore.put(asset.r2Key, bytes, "audio/mpeg");
	}

	// 3. D1: audio rows ready, then the chapter texts, the language version
	//    and the master row — the version becomes visible LAST, once
	//    everything it points at exists. Predetermined ids keep a re-run
	//    convergent (the REST batch is not transactional).
	const statements: Array<{ sql: string; params: Array<string | number | null> }> = [];
	for (const asset of planned) {
		statements.push({
			sql: `INSERT INTO audio_assets (id, chapter_i18n_id, version, status, r2_key, bytes, duration_s, content_type, lufs, provider, model, timings_json, cost_micros_usd, approved_by, approved_at)
				VALUES (?, ?, ?, 'ready', ?, ?, ?, 'audio/mpeg', ?, 'elevenlabs', ?, ?, ?, ?, ?)
				ON CONFLICT (id) DO UPDATE SET
					status = 'ready', r2_key = excluded.r2_key, bytes = excluded.bytes,
					duration_s = excluded.duration_s, lufs = excluded.lufs, provider = excluded.provider,
					model = excluded.model, timings_json = excluded.timings_json,
					cost_micros_usd = excluded.cost_micros_usd, approved_by = excluded.approved_by,
					approved_at = excluded.approved_at`,
			params: [
				asset.assetId,
				asset.chapterI18nId,
				asset.version,
				asset.r2Key,
				asset.bytes,
				asset.durationS,
				asset.lufs,
				asset.model,
				JSON.stringify({ lines: asset.timings, truePeakDbtp: asset.finalTruePeak }),
				asset.totalCost > 0 ? asset.totalCost : null,
				options.approvedBy,
				options.approvedBy ? now : null,
			],
		});
	}
	for (const chapter of chapters) {
		statements.push({
			sql: "UPDATE chapter_i18n SET status = ? WHERE id = ?",
			params: [versionStatus, chapter.chapter_i18n_id],
		});
	}
	statements.push(
		newReviewer
			? {
					sql: "UPDATE story_i18n SET status = ?, edited_by = COALESCE(?, edited_by), reviewed_by = ?, reviewed_at = ?, published_at = COALESCE(published_at, ?), updated_at = ? WHERE story_id = ? AND lang = ?",
					params: [versionStatus, editedBy, newReviewer, now, now, now, manifest.storyId, lang],
				}
			: {
					sql: "UPDATE story_i18n SET status = ?, edited_by = COALESCE(?, edited_by), published_at = COALESCE(published_at, ?), updated_at = ? WHERE story_id = ? AND lang = ?",
					params: [versionStatus, editedBy, now, now, manifest.storyId, lang],
				},
		{
			sql: "UPDATE stories SET status = 'published', updated_at = ? WHERE id = ?",
			params: [now, manifest.storyId],
		},
	);
	// 3b. Approved covers (add-story-covers decision 7): the story/book cover
	//     and each episode's, files uploaded BEFORE their D1 statement joins
	//     this batch; the revalidation below already covers their paths.
	const placedCovers: Array<{ episode: number | null; version: number }> = [];
	for (const episode of [null, ...chapters.map((chapter) => chapter.number)]) {
		const chapterRow = episode ? chapters.find((c) => c.number === episode) : null;
		if (episode && storyKind !== "book") {
			continue;
		}
		const placed = await placeCover(io, working, {
			episode,
			slug: i18n.slug,
			chapterI18nId: chapterRow?.chapter_i18n_id ?? null,
			lang: lang as Lang,
		});
		if (placed) {
			statements.push(placed.statement);
			placedCovers.push({ episode, version: placed.version });
		}
	}
	await io.d1.execute(statements);
	for (const { episode, version } of placedCovers) {
		working = markCoverPublished(working, episode, version);
	}

	// 4. Stale public objects: a book chapter that is paid now (free_chapters
	//    shrank) loses every public copy — after D1, so nothing live points
	//    at a deleted object mid-run.
	if (storyKind === "book") {
		const publicKeys = await io.publicStore.listKeys(`${lang}/${i18n.slug}/`);
		for (const chapter of chapters) {
			if (placement(story.free_chapters, chapter.number, storyKind) === "public+private") {
				continue;
			}
			const pattern = new RegExp(`^${lang}/${i18n.slug}/ch${chapter.number}-v\\d+\\.mp3$`);
			for (const key of publicKeys) {
				if (pattern.test(key)) {
					await io.publicStore.delete(key);
				}
			}
		}
	}

	// 5. Revalidation: the pinned tags + this language version's paths. The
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

	// 6. State: publish done, with the digest-bound versions (idempotency).
	const assetRows: PublishResult["assetRows"] = planned.map((asset) => ({
		chapterNumber: asset.chapterNumber,
		version: asset.version,
		r2Key: asset.r2Key,
		bytes: asset.bytes,
		durationS: asset.durationS,
		lufs: asset.lufs,
	}));
	let updated = upsertItem(working, "publish:done", {
		status: "done",
		inputHash: `publish:${now}`,
		output: { lang, assetRows, versions: plan, versionStatus, reviewedBy },
	});
	updated = setStepState(updated, "publish", { done: true });
	updated.lang = lang;
	await writeManifest(io.state, updated);

	return {
		...base,
		gates: [],
		refused: false,
		mode: assetRows.length > 0 ? "audio" : "text-only",
		assetRows,
		purgedTags: [...tags],
		purgedPaths: [...paths],
	};
}
