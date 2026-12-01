// Shared CLI helpers for the laptop scripts (pipeline CLI, `pnpm email`,
// `pnpm metrics`): --env resolution, the production-target confirmation,
// slug validation and the uniform failure exit.

import { createInterface } from "node:readline/promises";
import { InvalidArgumentError } from "commander";
import { PIPELINE_ENVS, type PipelineEnv } from "./config";

/** Resolve and validate a `--env` value. */
export function resolveEnv(globalEnv: string): PipelineEnv {
	const env = globalEnv as PipelineEnv;
	if (!PIPELINE_ENVS.includes(env)) {
		throw new Error(`--env must be one of ${PIPELINE_ENVS.join("|")}, got "${globalEnv}"`);
	}
	return env;
}

/** Print the error and exit 1 (every command's catch). */
export function fail(error: unknown): never {
	console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}

/**
 * The story-slug shape: lowercase ASCII alphanumerics, hyphen-separated — the
 * same segment rule as audio R2 keys (src/lib/audio/r2-key.ts), so every slug
 * can become an object key and a URL path segment unchanged.
 */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Throw a readable error for an invalid slug. */
export function assertSlug(slug: string): string {
	if (!SLUG_PATTERN.test(slug)) {
		throw new Error(
			`invalid slug "${slug}" — use lowercase letters, digits and single hyphens (e.g. hansel-and-gretel)`,
		);
	}
	return slug;
}

/** commander argument parser for `<slug>` arguments. */
export function parseSlugArg(value: string): string {
	try {
		return assertSlug(value);
	} catch (error) {
		throw new InvalidArgumentError(error instanceof Error ? error.message : String(error));
	}
}

export type ConfirmIo = {
	isTTY: boolean;
	/** Ask one question, return the typed answer. */
	ask: (question: string) => Promise<string>;
};

/** The process's stdin/stdout as a ConfirmIo. */
export function processConfirmIo(): ConfirmIo {
	return {
		isTTY: Boolean(process.stdin.isTTY),
		ask: async (question) => {
			const rl = createInterface({ input: process.stdin, output: process.stdout });
			try {
				return await rl.question(question);
			} finally {
				rl.close();
			}
		},
	};
}

/**
 * Production safety for MUTATING commands: against production, an
 * interactive terminal must type the environment name; a non-interactive run
 * must pass --yes. Staging (and read-only commands, which never call this)
 * proceed unprompted.
 */
export async function confirmMutation(
	env: PipelineEnv,
	action: string,
	options: { yes: boolean },
	io: ConfirmIo = processConfirmIo(),
): Promise<void> {
	if (env !== "production") {
		return;
	}
	if (io.isTTY) {
		const answer = await io.ask(
			`About to ${action} on PRODUCTION. Type "production" to continue: `,
		);
		if (answer.trim() !== "production") {
			throw new Error("not confirmed — nothing was changed");
		}
		return;
	}
	if (!options.yes) {
		throw new Error(
			`refusing to ${action} on production without confirmation: stdin is not a terminal — pass --yes to confirm`,
		);
	}
}
