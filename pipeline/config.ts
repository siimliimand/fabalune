// The pipeline's configuration (add-pipeline-cli task 1.2): a loader for the
// git-ignored `.env.pipeline` file plus per-environment resolution.
//
// Node-only by design — this module never enters the Worker bundle (the
// one-way import rule in pipeline/README.md). Values and their least-privilege
// recipes are documented in `.env.pipeline.example` and the owner runbook.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { DIALOGUE_CHUNK_CHARS, ELEVEN_V4_DIALOGUE_LIMIT } from "./providers/elevenlabs";

/** The environment a command runs against (`--env staging|production`). */
export type PipelineEnv = "staging" | "production";
export const PIPELINE_ENVS = ["staging", "production"] as const;

/** Where the loader looks for the env file (override in tests). */
export const PIPELINE_ENV_FILE = join(import.meta.dirname, "..", ".env.pipeline");

/**
 * Parse a `.env`-shaped file: `KEY=VALUE` lines, `#` comments, blank lines,
 * optional single/double quotes around values. No interpolation — the file
 * holds literal credentials.
 */
export function parseEnvFile(contents: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const rawLine of contents.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (line.length === 0 || line.startsWith("#")) {
			continue;
		}
		const eq = line.indexOf("=");
		if (eq <= 0) {
			throw new Error(`.env.pipeline: expected KEY=VALUE, got: ${line}`);
		}
		const key = line.slice(0, eq).trim();
		let value = line.slice(eq + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		out[key] = value;
	}
	return out;
}

const nonEmpty = z.string().min(1, "must be a non-empty value");

/**
 * The full file schema. Provider keys and the LLM triple are optional at
 * load time — `status` works without them — and required by the commands
 * that actually call those providers (see `requireConfig`).
 *
 * Exported for the offline test rig, which builds a valid config without a
 * file (tests/unit/pipeline-offline-rig.test.ts).
 */
export const pipelineFileSchema = z.object({
	CLOUDFLARE_ACCOUNT_ID: nonEmpty,
	CLOUDFLARE_API_TOKEN: nonEmpty,
	R2_ACCESS_KEY_ID: nonEmpty,
	R2_SECRET_ACCESS_KEY: nonEmpty,
	D1_DATABASE_ID_STAGING: nonEmpty,
	D1_DATABASE_ID_PRODUCTION: nonEmpty,
	R2_PUBLIC_BUCKET_STAGING: nonEmpty,
	R2_PUBLIC_BUCKET_PRODUCTION: nonEmpty,
	R2_PRIVATE_BUCKET_STAGING: nonEmpty,
	R2_PRIVATE_BUCKET_PRODUCTION: nonEmpty,
	SITE_ORIGIN_STAGING: z.string().url().default("https://staging.fabaluna.com"),
	SITE_ORIGIN_PRODUCTION: z.string().url().default("https://fabaluna.com"),
	REVALIDATE_TOKEN_STAGING: z.string().default(""),
	REVALIDATE_TOKEN_PRODUCTION: z.string().default(""),
	ELEVENLABS_API_KEY: z.string().default(""),
	/**
	 * EU data residency is an Enterprise-only feature (verified against the
	 * data-residency docs 2026-11-27) — the eu.residency host is unusable at
	 * Creator/Pro, so the DEFAULT IS OFF. Flip to true only on an Enterprise
	 * workspace with its own API key.
	 */
	ELEVENLABS_EU_HOST: z
		.string()
		.refine((v) => v === "" || v === "true" || v === "false", "must be true or false")
		.default("false"),
	/**
	 * The narration model. `eleven_v4` since 2026-11-28 (owner's quality
	 * decision — "not like AI voice"; live-smoked through this seam: line TTS
	 * + dialogue endpoint both accept it with our mp3_44100_192 format and
	 * voice settings, 100k-char API limit). v4 honours dictionary PHONEME
	 * tags (multilingual_v2 skipped them — alias-only) and non-English IPA
	 * NEEDS v4-class models. Caveat: v4 reads [square-bracket] inline audio
	 * tags ([pause], [whispers]) — script text must not contain brackets.
	 */
	ELEVENLABS_MODEL: z.string().default("eleven_v4"),
	/**
	 * The Text-to-Dialogue model — SEPARATE from ELEVENLABS_MODEL so the two
	 * endpoints can be A/B'd independently (multilingual_v2 rejected the
	 * dialogue endpoint, verified live 2026-11-27). eleven_v4 accepts the
	 * dialogue endpoint too (live-verified 2026-11-28).
	 */
	ELEVENLABS_DIALOGUE_MODEL: z.string().default("eleven_v4"),
	/**
	 * The Text-to-Dialogue per-request chunk budget in characters. Empty
	 * (default) → derived from the dialogue model (see dialogueChunkChars):
	 * eleven_v4's documented limit is 100,000 so a realistic episode renders
	 * as ONE continuous request; any other model keeps the conservative
	 * 2,000-char budget. An explicit value always wins — the escape hatch
	 * when a provider limit tightens or an oversized script must re-chunk.
	 */
	ELEVENLABS_DIALOGUE_CHUNK_CHARS: z
		.string()
		.refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) > 0), {
			message: "must be empty or a positive integer (characters per dialogue request)",
		})
		.default(""),
	LLM_API_KEY: z.string().default(""),
	LLM_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
	LLM_MODEL: z.string().default(""),
	/**
	 * Per-step model overrides — win over LLM_MODEL for that step only
	 * (2026-11-28: quality-critical retell/localize on gpt-6.2 Sol, the
	 * mechanical script on gpt-6 Luna). Empty = use LLM_MODEL.
	 */
	LLM_MODEL_RETELL: z.string().default(""),
	LLM_MODEL_LOCALIZE: z.string().default(""),
	LLM_MODEL_SCRIPT: z.string().default(""),
	/**
	 * reasoning.effort for the GPT-6 reasoning family — sent as
	 * `reasoning_effort` on every LLM call when set. These models default to
	 * MEDIUM and bill thinking tokens as output, so pin it; empty = don't
	 * send (non-reasoning models such as gpt-4.1 reject the parameter).
	 */
	LLM_REASONING_EFFORT: z
		.string()
		.refine((v) => ["", "none", "low", "medium", "high", "xhigh", "max"].includes(v), {
			message: "must be one of: none, low, medium, high, xhigh, max (or empty)",
		})
		.default(""),
	/**
	 * Covers (add-story-covers). The image model is served by OpenRouter's
	 * Image API (`<LLM_BASE_URL>/images`), NOT chat completions — verified
	 * 2026-12-02 (docs/spikes/cover-provider-verification.md). It reuses
	 * LLM_BASE_URL / LLM_API_KEY. Medium quality measured at $0.045/cover.
	 */
	IMAGE_MODEL: z.string().default("openai/gpt-image-2.6-sunburst"),
	IMAGE_QUALITY: z.enum(["auto", "low", "medium", "high", "xhigh", "max"]).default("medium"),
	/** The visual-brief + alt-text model. Empty = LLM_MODEL. */
	LLM_MODEL_COVER_BRIEF: z.string().default(""),
	/** The vision model that reads the title back (exact on the probe, $0.00017). */
	LLM_MODEL_COVER_OCR: z.string().default("openai/gpt-6-luna"),
	/** Regenerations after a misspelled title before the in-code fallback. */
	COVER_TITLE_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
	/** The intro/outro drafting model (add-audio-bookends). Empty = the retell model. */
	LLM_MODEL_BOOKENDS: z.string().default(""),
	PIPELINE_COST_LIMIT_USD: z.coerce.number().positive().default(25),
	/**
	 * The weekly-digest keys (add-weekly-email task 2.7) — OPTIONAL at load
	 * time: the dry-run needs none of them, a real `pnpm email weekly` send
	 * needs the Resend pair, and unsubscribe-url minting needs the signing
	 * key. The RUNTIME secrets live in wrangler (staging/production already
	 * carry them where magic links work); these laptop copies exist only so
	 * the script can reproduce the cron's exact behavior.
	 */
	RESEND_API_KEY: z.string().default(""),
	EMAIL_FROM: z.string().default(""),
	/** The dedicated unsubscribe signing key, else BETTER_AUTH_SECRET. */
	EMAIL_UNSUBSCRIBE_SECRET: z.string().default(""),
	BETTER_AUTH_SECRET: z.string().default(""),
});

export type PipelineFileConfig = z.infer<typeof pipelineFileSchema>;

/** The per-environment slice a command actually works with. */
export type ResolvedEnv = {
	readonly env: PipelineEnv;
	readonly d1DatabaseId: string;
	readonly publicBucket: string;
	readonly privateBucket: string;
	readonly siteOrigin: string;
	readonly revalidateToken: string;
};

export type PipelineConfig = PipelineFileConfig & { readonly resolved: ResolvedEnv };

/** Load and validate `.env.pipeline`; throws a readable error when absent. */
export function loadPipelineConfig(
	env: PipelineEnv,
	file: string = PIPELINE_ENV_FILE,
): PipelineConfig {
	if (!existsSync(file)) {
		throw new Error(
			`Missing ${file}. Copy .env.pipeline.example to .env.pipeline and fill in the credentials (see docs/owner-runbook.md, the pipeline section).`,
		);
	}
	let parsed: PipelineFileConfig;
	try {
		parsed = pipelineFileSchema.parse(parseEnvFile(readFileSync(file, "utf8")));
	} catch (error) {
		const detail =
			error instanceof z.ZodError
				? error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
				: String(error);
		throw new Error(`Invalid .env.pipeline: ${detail}`);
	}
	assertEnvironmentsDistinct(parsed);
	const resolved: ResolvedEnv =
		env === "staging"
			? {
					env,
					d1DatabaseId: parsed.D1_DATABASE_ID_STAGING,
					publicBucket: parsed.R2_PUBLIC_BUCKET_STAGING,
					privateBucket: parsed.R2_PRIVATE_BUCKET_STAGING,
					siteOrigin: parsed.SITE_ORIGIN_STAGING,
					revalidateToken: parsed.REVALIDATE_TOKEN_STAGING,
				}
			: {
					env,
					d1DatabaseId: parsed.D1_DATABASE_ID_PRODUCTION,
					publicBucket: parsed.R2_PUBLIC_BUCKET_PRODUCTION,
					privateBucket: parsed.R2_PRIVATE_BUCKET_PRODUCTION,
					siteOrigin: parsed.SITE_ORIGIN_PRODUCTION,
					revalidateToken: parsed.REVALIDATE_TOKEN_PRODUCTION,
				};
	return { ...parsed, resolved };
}

/**
 * Staging and production must never resolve to the same database or bucket:
 * a copy-paste slip in `.env.pipeline` would make every "staging" run write
 * production (the wrangler name-resolution gotcha in AGENTS.md, in .env form).
 */
export function assertEnvironmentsDistinct(config: PipelineFileConfig): void {
	const pairs: Array<[string, string, string]> = [
		["D1_DATABASE_ID", config.D1_DATABASE_ID_STAGING, config.D1_DATABASE_ID_PRODUCTION],
		["R2_PUBLIC_BUCKET", config.R2_PUBLIC_BUCKET_STAGING, config.R2_PUBLIC_BUCKET_PRODUCTION],
		["R2_PRIVATE_BUCKET", config.R2_PRIVATE_BUCKET_STAGING, config.R2_PRIVATE_BUCKET_PRODUCTION],
	];
	const same = pairs.filter(([, staging, production]) => staging.trim() === production.trim());
	if (same.length > 0) {
		throw new Error(
			`.env.pipeline: ${same.map(([name]) => `${name}_STAGING equals ${name}_PRODUCTION`).join("; ")} — staging and production must be different resources`,
		);
	}
}

/**
 * Fail with a named-key message when a command needs a value the file leaves
 * empty (provider keys, per-environment revalidate tokens).
 */
export function requireConfig<K extends keyof PipelineConfig>(
	config: PipelineConfig,
	keys: readonly K[],
): void {
	const missing = keys.filter((key) => {
		const value = config[key];
		return typeof value !== "string" || value.length === 0;
	});
	if (missing.length > 0) {
		throw new Error(
			`.env.pipeline is missing ${missing.join(", ")} — required for this command (see .env.pipeline.example).`,
		);
	}
}

/** The EU-residency host the ElevenLabs SDK itself exposes. */
export const ELEVENLABS_EU_BASE_URL = "https://api.eu.residency.elevenlabs.io";
export const ELEVENLABS_DEFAULT_BASE_URL = "https://api.elevenlabs.io";

/** The ElevenLabs base URL for this configuration (EU residency by default). */
export function elevenlabsBaseUrl(config: PipelineConfig): string {
	return config.ELEVENLABS_EU_HOST === "false"
		? ELEVENLABS_DEFAULT_BASE_URL
		: ELEVENLABS_EU_BASE_URL;
}

/** The configured cost limit in micro-dollars (the cost module's unit). */
export function costLimitMicros(config: PipelineConfig): number {
	return Math.round(config.PIPELINE_COST_LIMIT_USD * 1_000_000);
}

/**
 * The resolved dialogue chunk budget in characters per request
 * (add-dialogue-voice-default decision 2): an explicit
 * ELEVENLABS_DIALOGUE_CHUNK_CHARS wins; the empty default derives from the
 * dialogue model — eleven_v4 → 100,000 (its documented per-request limit,
 * so a realistic episode is ONE request; chapters are ≤ ~15k chars), any
 * other model → DIALOGUE_CHUNK_CHARS (the conservative legacy budget). The
 * voice step consumes this for chunking AND its item input hashes, so a
 * budget change re-renders instead of silently skipping.
 */
export function dialogueChunkChars(config: PipelineConfig): number {
	const explicit = config.ELEVENLABS_DIALOGUE_CHUNK_CHARS;
	if (explicit.length > 0) {
		return Number.parseInt(explicit, 10);
	}
	return config.ELEVENLABS_DIALOGUE_MODEL === "eleven_v4"
		? ELEVEN_V4_DIALOGUE_LIMIT
		: DIALOGUE_CHUNK_CHARS;
}
