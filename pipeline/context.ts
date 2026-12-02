// The pipeline's shared IO context: what every step receives instead of
// reaching for globals. `buildContext` wires the real clients (D1 REST, the
// two R2 buckets, the manifest store, the provider seams); the offline test
// rig (task 3.5) and the dry-run mode substitute fakes for the same
// interfaces — the steps never know the difference.

import { existsSync } from "node:fs";
import { z } from "zod";
import type { PipelineConfig, PipelineEnv } from "./config";
import { loadPipelineConfig, PIPELINE_ENV_FILE, pipelineFileSchema } from "./config";
import type { D1ClientConfig, D1QueryResult, D1Statement } from "./io/d1-rest";
import { d1Query } from "./io/d1-rest";
import type { Manifest } from "./io/manifest";
import { readManifest } from "./io/manifest";
import { R2Client } from "./io/r2-s3";
import { dirStateStore, r2StateStore, type StateStore } from "./io/store";
import { ElevenLabsProvider, type SpeechProvider } from "./providers/elevenlabs";
import type { LlmConfig } from "./providers/llm";

/**
 * The D1 write/read surface the steps use. An interface (not the REST client
 * class) so tests substitute an in-memory fake and the C21 Workflows move
 * can swap the transport without touching a step.
 */
export interface D1Database {
	rows<Row>(statement: D1Statement, rowSchema: z.ZodType<Row>): Promise<Row[]>;
	execute(
		statements: D1Statement | D1Statement[],
	): Promise<Array<D1QueryResult<Record<string, unknown>>>>;
}

/** The real D1 REST client, wrapped in the interface. */
export function restD1(config: D1ClientConfig): D1Database {
	return {
		rows: async (statement, rowSchema) => {
			const result = await d1Query(config, statement, rowSchema);
			return result[0]?.results ?? [];
		},
		execute: (statements) => d1Query(config, statements, z.record(z.string(), z.unknown())),
	};
}

/**
 * The object-store surface (a structural subset of R2Client): segments,
 * masters, scripts, sheets and artifacts go through this so the offline rig
 * can use a memory store.
 */
export interface ObjectStore {
	put(key: string, body: Uint8Array<ArrayBuffer> | string, contentType?: string): Promise<void>;
	get(key: string): Promise<Uint8Array<ArrayBuffer>>;
	getText(key: string): Promise<string>;
	head(key: string): Promise<{ bytes: number; contentType: string } | null>;
	delete(key: string): Promise<void>;
	listKeys(prefix: string): Promise<string[]>;
}

export interface PipelineIo {
	readonly config: PipelineConfig;
	readonly d1: D1Database;
	/** The PRIVATE bucket: segments, masters, scripts, manifests, artifacts. */
	readonly privateStore: ObjectStore;
	/** The PUBLIC bucket: published free-chapter audio only. */
	readonly publicStore: ObjectStore;
	/** Manifest store (private bucket; a dir store under --state-dir). */
	state: StateStore;
	elevenlabs: SpeechProvider | null;
	readonly llm: LlmConfig | null;
}

/** The resolved clients for one --env run. */
export function buildContext(env: PipelineEnv, file?: string): PipelineIo {
	const config = loadPipelineConfig(env, file);
	const d1Config: D1ClientConfig = {
		accountId: config.CLOUDFLARE_ACCOUNT_ID,
		apiToken: config.CLOUDFLARE_API_TOKEN,
		databaseId: config.resolved.d1DatabaseId,
	};
	const privateR2 = new R2Client({
		accountId: config.CLOUDFLARE_ACCOUNT_ID,
		accessKeyId: config.R2_ACCESS_KEY_ID,
		secretAccessKey: config.R2_SECRET_ACCESS_KEY,
		bucket: config.resolved.privateBucket,
	});
	const publicR2 = new R2Client({
		accountId: config.CLOUDFLARE_ACCOUNT_ID,
		accessKeyId: config.R2_ACCESS_KEY_ID,
		secretAccessKey: config.R2_SECRET_ACCESS_KEY,
		bucket: config.resolved.publicBucket,
	});
	return {
		config,
		d1: restD1(d1Config),
		privateStore: privateR2,
		publicStore: publicR2,
		state: r2StateStore(privateR2),
		elevenlabs: null, // lazily attached by the commands that need it
		llm: config.LLM_API_KEY
			? {
					baseUrl: config.LLM_BASE_URL,
					apiKey: config.LLM_API_KEY,
					model: config.LLM_MODEL,
					reasoningEffort: config.LLM_REASONING_EFFORT || undefined,
				}
			: null,
	};
}

/**
 * The ElevenLabs provider, built lazily so a status/source run never
 * constructs the SDK client (and its import cost) needlessly.
 */
export function getElevenlabs(io: PipelineIo): SpeechProvider {
	if (io.elevenlabs) {
		return io.elevenlabs;
	}
	const provider = new ElevenLabsProvider({
		apiKey: io.config.ELEVENLABS_API_KEY,
		euHost: io.config.ELEVENLABS_EU_HOST !== "false",
	});
	(io as { elevenlabs: SpeechProvider | null }).elevenlabs = provider;
	return provider;
}

/** Require the LLM config (retell/localize/script). */
export function getLlm(io: PipelineIo): LlmConfig {
	if (!io.llm) {
		throw new Error(
			".env.pipeline is missing LLM_API_KEY — required for this command (see .env.pipeline.example).",
		);
	}
	return io.llm;
}

/** The steps that call the LLM, each with its own optional model override. */
export type LlmStep = "retell" | "localize" | "script" | "cover" | "cover-ocr" | "bookends";

/**
 * The LLM config for one step: the per-step model override
 * (LLM_MODEL_RETELL / _LOCALIZE / _SCRIPT) wins over LLM_MODEL, so quality-
 * critical prose and mechanical JSON can ride different models (2026-11-28:
 * retell/localize → gpt-6.2 Sol, script → gpt-6 Luna). The base URL, key and
 * reasoning effort are shared.
 */
export function getLlmFor(io: PipelineIo, step: LlmStep): LlmConfig {
	const base = getLlm(io);
	const overrides: Record<LlmStep, string> = {
		retell: io.config.LLM_MODEL_RETELL,
		localize: io.config.LLM_MODEL_LOCALIZE,
		script: io.config.LLM_MODEL_SCRIPT,
		// add-story-covers: the brief/alt model and the vision title reader.
		cover: io.config.LLM_MODEL_COVER_BRIEF,
		"cover-ocr": io.config.LLM_MODEL_COVER_OCR,
		// add-audio-bookends: intro/outro drafting; empty = the retell model.
		bookends: io.config.LLM_MODEL_BOOKENDS || io.config.LLM_MODEL_RETELL,
	};
	const override = overrides[step];
	return override ? { ...base, model: override } : base;
}

function offlineNoR2(): never {
	throw new Error("offline status: no R2 access");
}

/**
 * An offline context for `status --state-dir` (add-pipeline-cli design
 * decision 4's store abstraction): manifests read from a local directory,
 * D1 probes fail softly (the status step catches), nothing touches the
 * network — so `pnpm pipeline status` works against no state and no
 * credentials.
 */
export function buildOfflineContext(stateDir: string): PipelineIo {
	const fileConfig = existsSync(PIPELINE_ENV_FILE)
		? loadPipelineConfig("staging")
		: pipelineFileSchema.parse({
				CLOUDFLARE_ACCOUNT_ID: "offline",
				CLOUDFLARE_API_TOKEN: "offline",
				R2_ACCESS_KEY_ID: "offline",
				R2_SECRET_ACCESS_KEY: "offline",
				D1_DATABASE_ID_STAGING: "offline",
				D1_DATABASE_ID_PRODUCTION: "offline",
				R2_PUBLIC_BUCKET_STAGING: "offline",
				R2_PUBLIC_BUCKET_PRODUCTION: "offline",
				R2_PRIVATE_BUCKET_STAGING: "offline",
				R2_PRIVATE_BUCKET_PRODUCTION: "offline",
			});
	const config: PipelineConfig = {
		...fileConfig,
		resolved: {
			env: "staging",
			d1DatabaseId: fileConfig.D1_DATABASE_ID_STAGING,
			publicBucket: fileConfig.R2_PUBLIC_BUCKET_STAGING,
			privateBucket: fileConfig.R2_PRIVATE_BUCKET_STAGING,
			siteOrigin: fileConfig.SITE_ORIGIN_STAGING,
			revalidateToken: fileConfig.REVALIDATE_TOKEN_STAGING,
		},
	};
	const noR2: ObjectStore = {
		put: offlineNoR2,
		get: offlineNoR2,
		getText: offlineNoR2,
		head: async () => null,
		delete: offlineNoR2,
		listKeys: async () => [],
	};
	return {
		config,
		d1: {
			rows: async () => {
				throw new Error("offline status: no D1 access");
			},
			execute: async () => {
				throw new Error("offline status: no D1 access");
			},
		},
		privateStore: noR2,
		publicStore: noR2,
		state: dirStateStore(stateDir),
		elevenlabs: null,
		llm: null,
	};
}

/**
 * Load a story-language's manifest or fail with the step that must run
 * first — every step after source requires prior state.
 */
export async function requireManifest(
	io: PipelineIo,
	slug: string,
	lang: string,
): Promise<Manifest> {
	const manifest = await readManifest(io.state, slug, lang);
	if (!manifest) {
		throw new Error(
			`No pipeline state for ${slug} (${lang}) — run \`pnpm pipeline source ${slug} ...\` first.`,
		);
	}
	return manifest;
}
