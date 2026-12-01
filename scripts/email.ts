#!/usr/bin/env node

// The email CLI (add-weekly-email task 2.7, design decision 6): dry-run
// checks, unsubscribe-link minting and manual digest runs from the
// terminal, exactly like every other owner surface in this repo. Commands:
//
//   pnpm email weekly --env staging [--dry-run] [--lang en]
//   pnpm email unsubscribe-url --user <id> [--env staging] [--lang en]
//
// The `weekly` command runs the SAME orchestrator the Friday cron runs
// (runWeeklyEmail, src/lib/email/resend.ts), with its ports wired to the
// pipeline's D1 REST client over the query layer's plan builders — the
// metrics-script pattern (one source, two executors; C10). Dry-run swaps
// the send/stamp ports for recording no-ops, so the code path is literally
// the cron's. scripts/ may import pipeline/ and src/; the one-way rule
// only forbids src/ → pipeline/.

import { Command } from "commander";
import { z } from "zod";
import { loadPipelineConfig, type PipelineEnv } from "../pipeline/config";
import { confirmMutation, fail, resolveEnv } from "../pipeline/env";
import { type D1ClientConfig, d1Execute, d1Rows } from "../pipeline/io/d1-rest";
import { buildWeeklyPlans, type OptedInRecipient, stampEmailedPlan } from "../src/db/queries/email";
import { createDigestSender, runWeeklyEmail } from "../src/lib/email/resend";
import { signUnsubscribeToken } from "../src/lib/email/unsubscribe-token";
import { siteUrl } from "../src/lib/seo/site-url";

const program = new Command();

program
	.name("pnpm email")
	.description("Fabaluna weekly email: dry-run the digest, mint unsubscribe links, run it now.")
	.option("--env <env>", "target environment (staging|production)", "staging")
	.option("--yes", "confirm a mutating command against production when stdin is not a terminal");

/** Production safety for this script's mutating commands (pipeline/env.ts). */
async function confirmTarget(env: PipelineEnv, action: string): Promise<void> {
	await confirmMutation(env, action, { yes: Boolean(program.opts().yes) });
}

/** The REST client's credentials slice (the metrics script's construction). */
function d1ConfigOf(env: PipelineEnv): D1ClientConfig {
	const config = loadPipelineConfig(env);
	return {
		accountId: config.CLOUDFLARE_ACCOUNT_ID,
		apiToken: config.CLOUDFLARE_API_TOKEN,
		databaseId: config.resolved.d1DatabaseId,
	};
}

// The REST rows' shapes: the plans' explicit SQL aliases (the same raw
// shapes the binding path maps — src/db/queries/email.ts). Validating here
// checks the wire format at the seam.
const optedInRowSchema = z.object({
	user_id: z.string(),
	email: z.string(),
	last_emailed_at: z.number().nullable(),
	opted_in_at: z.number(),
});
const digestRowSchema = z.object({
	story_id: z.string(),
	slug: z.string(),
	title: z.string(),
	summary: z.string().nullable(),
	type: z.string(),
	published_at: z.number(),
});

// ---------------------------------------------------------------------------
// weekly
// ---------------------------------------------------------------------------

program
	.command("weekly")
	.description("run the weekly digest (the Friday cron, on demand)")
	.option("--lang <lang>", "the digest language", "en")
	.option("--dry-run", "select and build but send nothing and stamp nothing", false)
	.action(async (options: Record<string, string | boolean>) => {
		try {
			const env = resolveEnv(program.opts().env as string);
			const config = loadPipelineConfig(env);
			const db = d1ConfigOf(env);
			const lang = String(options.lang);
			const dryRun = Boolean(options.dryRun);
			if (!dryRun) {
				await confirmTarget(env, `send the ${lang} weekly digest`);
			}

			// The REST-wired ports over the query layer's plans: the cron's
			// exact statements (design decision 6).
			const ports = {
				now: () => Date.now(),
				origin: config.resolved.siteOrigin,
				languages: [lang],
				listOptedIn: async (): Promise<OptedInRecipient[]> => {
					const plans = buildWeeklyPlans(lang, 0, Date.now());
					const rows = await d1Rows(db, plans.optedIn, optedInRowSchema);
					return rows.map((row) => ({
						userId: row.user_id,
						email: row.email,
						lastEmailedAt: row.last_emailed_at,
						optedInAt: row.opted_in_at,
					}));
				},
				listNewStories: async (
					lang_: string,
					since: number,
					until: number,
				): Promise<Array<{ slug: string; title: string }>> => {
					const plans = buildWeeklyPlans(lang_, since, until);
					const rows = await d1Rows(db, plans.newStories, digestRowSchema);
					return rows.map((row) => ({ slug: row.slug, title: row.title }));
				},
				stamp: async (userId: string, at: number) => {
					await d1Execute(db, [stampEmailedPlan(userId, at)]);
				},
			} satisfies Partial<import("../src/lib/email/resend").WeeklyEmailPorts>;

			if (dryRun) {
				// The cron's code path with recording NO-OPS in BOTH write ports:
				// selection and content are exercised, nothing moves. (Overriding
				// only `send` would let the orchestrator's stamp-after-send still
				// write — found live in the staging sweep 2026-11-28.) The
				// signing key is a labeled THROWAWAY: the built messages'
				// unsubscribe tokens are never delivered (only subjects print),
				// and real links come from the runtime's secrets.
				const drafts: Array<{ to: string; subject: string }> = [];
				const slices = await runWeeklyEmail(
					{ NEXTJS_ENV: "development", BETTER_AUTH_SECRET: "dry-run-throwaway-key" },
					{
						...ports,
						send: async (message) => {
							drafts.push({ to: message.to, subject: message.subject });
						},
						stamp: async () => {},
					},
				);
				console.log(`Dry run — ${env} — ${lang} (nothing sent, nothing stamped)`);
				for (const slice of slices) {
					console.log(
						`  recipients: ${slice.recipients}, would send: ${slice.sent}, empty windows: ${slice.skippedEmpty}, failures: ${slice.failed}`,
					);
				}
				for (const draft of drafts) {
					console.log(`  → ${draft.to}: "${draft.subject}"`);
				}
				return;
			}

			// A real send needs the laptop copies of the runtime secrets
			// (wrangler's values; see .env.pipeline.example). The signing key
			// may come from either name — the same fallback the runtime uses.
			const missing: string[] = [];
			if (!config.RESEND_API_KEY) missing.push("RESEND_API_KEY");
			if (!config.EMAIL_FROM) missing.push("EMAIL_FROM");
			if (!config.EMAIL_UNSUBSCRIBE_SECRET && !config.BETTER_AUTH_SECRET) {
				missing.push("EMAIL_UNSUBSCRIBE_SECRET (or BETTER_AUTH_SECRET)");
			}
			if (missing.length > 0) {
				throw new Error(
					`.env.pipeline is missing ${missing.join(", ")} — required for a real send (use --dry-run to select without sending; see .env.pipeline.example).`,
				);
			}

			const slices = await runWeeklyEmail(
				{
					RESEND_API_KEY: config.RESEND_API_KEY,
					EMAIL_FROM: config.EMAIL_FROM,
					EMAIL_UNSUBSCRIBE_SECRET: config.EMAIL_UNSUBSCRIBE_SECRET,
					BETTER_AUTH_SECRET: config.BETTER_AUTH_SECRET,
				},
				{
					...ports,
					send: createDigestSender(
						{ RESEND_API_KEY: config.RESEND_API_KEY, EMAIL_FROM: config.EMAIL_FROM },
						{ log: console },
					),
				},
			);
			console.log(`Weekly digest — ${env} — ${lang}`);
			for (const slice of slices) {
				console.log(
					`  sent ${slice.sent}/${slice.recipients} (${slice.skippedEmpty} empty, ${slice.failed} failed)`,
				);
			}
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// unsubscribe-url
// ---------------------------------------------------------------------------

program
	.command("unsubscribe-url")
	.description("mint a one-step unsubscribe link for a user (owner verification)")
	.requiredOption("--user <id>", "the auth user's id")
	.option("--lang <lang>", "the link's language prefix", "en")
	.action(async (options: Record<string, string>) => {
		try {
			const env = resolveEnv(program.opts().env as string);
			const config = loadPipelineConfig(env);
			const key = config.EMAIL_UNSUBSCRIBE_SECRET || config.BETTER_AUTH_SECRET;
			if (!key) {
				throw new Error(
					".env.pipeline is missing EMAIL_UNSUBSCRIBE_SECRET (or BETTER_AUTH_SECRET) — the target environment's signing key (see .env.pipeline.example).",
				);
			}
			const token = await signUnsubscribeToken(options.user, key);
			console.log(
				siteUrl(config.resolved.siteOrigin, `/${options.lang}/unsubscribe?token=${token}`),
			);
		} catch (error) {
			fail(error);
		}
	});

program.parseAsync(process.argv).catch(fail);
