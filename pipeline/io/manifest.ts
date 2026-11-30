// The state manifest (add-pipeline-cli design decision 4): one JSON document
// per (story, language) at pipeline/<slug>/<lang>/manifest.json recording the
// step ladder, per-item statuses with input hashes, accumulated costs and the
// PREDETERMINED row ULIDs. Resumability and idempotency rest on two rules:
//
// 1. A step skips an item whose input hash is unchanged — but generated audio
//    is not deterministic, so "same input" NEVER triggers regeneration; only
//    an explicit --redo does (content-pipeline "No silent regeneration").
// 2. Publish row ids are generated into the manifest BEFORE the first write,
//    so a re-run after a partial D1 REST failure writes the same rows again
//    instead of duplicating them (design decision 1).

import { createHash } from "node:crypto";
import { z } from "zod";
import type { AllStepName } from "../../src/lib/pipeline/status-ladder";
import { stepsFor } from "../../src/lib/pipeline/status-ladder";
import { newUlid } from "../../src/lib/ulid";
import type { StateStore } from "./store";

/** Stable hash of a step item's inputs (the skip / redo decision). */
export function inputHash(...parts: ReadonlyArray<string | number | null>): string {
	const hash = createHash("sha256");
	for (const part of parts) {
		hash.update(String(part));
		hash.update("\u0000");
	}
	return hash.digest("hex");
}

/** One pipeline item's state (a retell draft, a voice line, a master…). */
const itemStateSchema = z.object({
	status: z.enum(["done", "failed"]),
	/** Hash of the item's inputs; unchanged hash → skip. */
	inputHash: z.string(),
	attempts: z.number().int().min(0).default(0),
	/** The item's captured provider cost (micro-dollars), null when free. */
	costMicrosUsd: z.number().int().nullish(),
	/** Step-specific outputs (segment keys, measured loudness, transcript…). */
	output: z.record(z.string(), z.unknown()).nullish(),
	/** The failure detail when status is "failed". */
	error: z.string().nullish(),
});
export type ItemState = z.infer<typeof itemStateSchema>;

/** Per-step completion, with an optional recorded blocker (the status report).
 * The voice step also records its completed mode (add-dialogue-voice-default
 * decision 3): master's segment-plan selection reads it, and an ABSENT mode
 * (every archived manifest) keeps the legacy behavior. */
const stepStateSchema = z.object({
	doneAt: z.string().nullish(),
	blocked: z.string().nullish(),
	mode: z.enum(["line", "dialogue"]).nullish(),
});
export type StepState = z.infer<typeof stepStateSchema>;

/**
 * Predetermined row ids. Every D1 row the pipeline can write gets its ULID
 * here BEFORE the first write, keyed by the natural key it will carry.
 */
const rowIdsSchema = z.object({
	storyId: z.string(),
	/** Chapter number → chapters.id. */
	chapterIds: z.record(z.string(), z.string()).default({}),
	/** `${chapterNumber}:${lang}` → chapter_i18n.id. */
	chapterI18nIds: z.record(z.string(), z.string()).default({}),
	/** `${chapterNumber}:${version}` → audio_assets.id. */
	audioAssetIds: z.record(z.string(), z.string()).default({}),
});
export type RowIds = z.infer<typeof rowIdsSchema>;

const manifestSchema = z.object({
	version: z.literal(1),
	storySlug: z.string(),
	storyId: z.string(),
	lang: z.string(),
	originLang: z.string(),
	storyType: z.enum(["tale", "book"]),
	steps: z.record(z.string(), stepStateSchema).default({}),
	items: z.record(z.string(), itemStateSchema).default({}),
	overrides: z.object({ length: z.boolean().default(false) }).default({ length: false }),
	/** Accumulated spend in micro-dollars (integer, the schema's convention). */
	costs: z
		.object({
			totalMicrosUsd: z.number().int().min(0).default(0),
			byStep: z.record(z.string(), z.number().int()).default({}),
		})
		.default({ totalMicrosUsd: 0, byStep: {} }),
	rowIds: rowIdsSchema,
});
export type Manifest = z.infer<typeof manifestSchema>;

/** The private-bucket key of a story-language manifest. */
export function manifestKey(slug: string, lang: string): string {
	return `pipeline/${slug}/${lang}/manifest.json`;
}

/**
 * Create a manifest with fresh predetermined ids (a NEW story-language).
 * `chapterNumbers` pre-registers the known chapters (source creates them);
 * publish registers audio asset ids as it goes.
 */
export function createManifest(params: {
	storySlug: string;
	lang: string;
	originLang: string;
	storyType: "tale" | "book";
	chapterNumbers?: readonly number[];
}): Manifest {
	const rowIds: RowIds = {
		storyId: newUlid(),
		chapterIds: {},
		chapterI18nIds: {},
		audioAssetIds: {},
	};
	for (const number of params.chapterNumbers ?? []) {
		ensureChapterIds(rowIds, number, params.lang);
	}
	return manifestSchema.parse({
		version: 1,
		storySlug: params.storySlug,
		storyId: rowIds.storyId,
		lang: params.lang,
		originLang: params.originLang,
		storyType: params.storyType,
		rowIds,
	});
}

/** Read a manifest; null when the story-language has no state yet. */
export async function readManifest(
	store: StateStore,
	slug: string,
	lang: string,
): Promise<Manifest | null> {
	const contents = await store.read(manifestKey(slug, lang));
	if (contents === null) {
		return null;
	}
	return manifestSchema.parse(JSON.parse(contents));
}

/** Write a manifest back (the store serializes deterministically enough). */
export async function writeManifest(store: StateStore, manifest: Manifest): Promise<void> {
	await store.write(
		manifestKey(manifest.storySlug, manifest.lang),
		JSON.stringify(manifest, null, "\t"),
	);
}

/** All manifests under pipeline/ (the status report's discovery). */
export async function listManifests(store: StateStore): Promise<Manifest[]> {
	const keys = await store.list("pipeline/");
	const manifests: Manifest[] = [];
	for (const key of keys) {
		if (!key.endsWith("/manifest.json")) {
			continue;
		}
		const contents = await store.read(key);
		if (contents !== null) {
			manifests.push(manifestSchema.parse(JSON.parse(contents)));
		}
	}
	return manifests;
}

// ---------------------------------------------------------------------------
// Mutation helpers (pure: return a NEW manifest, never mutate in place —
// callers re-assign and write once per step run).
// ---------------------------------------------------------------------------

function clone(manifest: Manifest): Manifest {
	return structuredClone(manifest);
}

/** Ensure the predetermined ids for one chapter exist; returns them. */
export function ensureChapterIds(
	rowIds: RowIds,
	chapterNumber: number,
	lang: string,
): { chapterId: string; chapterI18nId: string } {
	const numberKey = String(chapterNumber);
	const i18nKey = `${numberKey}:${lang}`;
	if (!rowIds.chapterIds[numberKey]) {
		rowIds.chapterIds[numberKey] = newUlid();
	}
	if (!rowIds.chapterI18nIds[i18nKey]) {
		rowIds.chapterI18nIds[i18nKey] = newUlid();
	}
	return { chapterId: rowIds.chapterIds[numberKey], chapterI18nId: rowIds.chapterI18nIds[i18nKey] };
}

/** Ensure the predetermined audio asset id for a chapter version. */
export function ensureAudioAssetId(rowIds: RowIds, chapterNumber: number, version: number): string {
	const key = `${chapterNumber}:${version}`;
	if (!rowIds.audioAssetIds[key]) {
		rowIds.audioAssetIds[key] = newUlid();
	}
	return rowIds.audioAssetIds[key];
}

/** Record an item's state, updating attempts/cost/outputs. */
export function upsertItem(
	manifest: Manifest,
	itemKey: string,
	state: Partial<ItemState> & Pick<ItemState, "status" | "inputHash">,
): Manifest {
	const next = clone(manifest);
	const previous = next.items[itemKey];
	next.items[itemKey] = {
		status: state.status,
		inputHash: state.inputHash,
		attempts: state.attempts ?? previous?.attempts ?? 0,
		costMicrosUsd: state.costMicrosUsd ?? previous?.costMicrosUsd ?? null,
		output: state.output ?? previous?.output ?? null,
		error: state.error ?? null,
	};
	if (state.costMicrosUsd !== null && state.costMicrosUsd !== undefined) {
		// Costs add once per item: subtract the previously recorded amount first.
		const previousCost = previous?.costMicrosUsd ?? 0;
		const delta = state.costMicrosUsd - previousCost;
		if (delta !== 0) {
			next.costs.totalMicrosUsd += delta;
			const step = itemKey.split(":")[0];
			next.costs.byStep[step] = (next.costs.byStep[step] ?? 0) + delta;
		}
	}
	return next;
}

/** Get an item's state (null when never recorded). */
export function getItem(manifest: Manifest, itemKey: string): ItemState | null {
	return manifest.items[itemKey] ?? null;
}

/** Mark a step done (or blocked, with the reason the status report shows).
 * `mode` sticks once recorded: the voice step passes its completed mode on
 * every run, the other steps never touch it. */
export function setStepState(
	manifest: Manifest,
	step: AllStepName,
	state: { done?: boolean; blocked?: string; mode?: "line" | "dialogue" },
): Manifest {
	const next = clone(manifest);
	next.steps[step] = {
		doneAt: state.done === false ? null : new Date().toISOString(),
		blocked: state.blocked ?? null,
		mode: state.mode ?? next.steps[step]?.mode ?? null,
	};
	return next;
}

/** True when a step has been completed. */
export function stepDone(manifest: Manifest, step: AllStepName): boolean {
	return manifest.steps[step]?.doneAt != null;
}

/**
 * The per-step reports the status report needs: done flags from the step
 * states, the recorded blocker, in the ladder order of this language.
 */
export function stepReports(manifest: Manifest) {
	const ladder = stepsFor(manifest.originLang, manifest.lang);
	return ladder.map((step) => {
		const state = manifest.steps[step];
		const done = state?.doneAt != null;
		const blocker = done
			? null
			: state?.blocked
				? ({ kind: "unmet_gate", detail: state.blocked } as const)
				: ({ kind: "not_started" } as const);
		return { step, done, blocker };
	});
}
