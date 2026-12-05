#!/usr/bin/env node

// The metrics CLI (add-listen-tracking task 3.4, design decision 9): the
// owner reviews the roadmap gates and the language payback from the
// terminal, exactly like every other owner surface in this repo. Commands:
//
//   pnpm metrics gates --lang en [--days 28]   (also prints one voice-sample
//                                               line, labelled outside the gates)
//   pnpm metrics payback [--lang en]
//   pnpm metrics rollup                       (the nightly job, run manually)
//   pnpm metrics revenue --lang en --month 2026-12 --net-usd 12.34 [--note …]
//
// Every command takes --env staging|production (default staging) and reads
// the git-ignored `.env.pipeline` (the pipeline's config loader + D1 REST
// client — the laptop→D1 seam from add-pipeline-cli). scripts/ may import
// pipeline/ and src/; the one-way rule only forbids src/ → pipeline/.

import { Command } from "commander";
import { z } from "zod";
import { loadPipelineConfig, type PipelineEnv } from "../pipeline/config";
import { confirmMutation, fail, resolveEnv } from "../pipeline/env";
import { type D1ClientConfig, d1Execute, d1Rows } from "../pipeline/io/d1-rest";
import {
	chapterProgression,
	checkoutPerPaywallView,
	languagePayback,
	type MetricRead,
	payingShare,
	returnShare,
	samplePlays,
	startDayFor,
	taleCompletion,
} from "../src/lib/analytics/metrics";
import { buildRollupPlans } from "../src/lib/analytics/rollup";

const program = new Command();

program
	.name("pnpm metrics")
	.description("Fabaluna listening analytics: gates, payback, rollup, revenue.")
	.option("--env <env>", "target environment (staging|production)", "staging")
	.option("--yes", "confirm a mutating command against production when stdin is not a terminal");

/** Production safety for this script's mutating commands (pipeline/env.ts). */
async function confirmTarget(env: PipelineEnv, action: string): Promise<void> {
	await confirmMutation(env, action, { yes: Boolean(program.opts().yes) });
}

/** The REST client's credentials slice (the pipeline context's construction). */
function d1ConfigOf(env: PipelineEnv): D1ClientConfig {
	const config = loadPipelineConfig(env);
	return {
		accountId: config.CLOUDFLARE_ACCOUNT_ID,
		apiToken: config.CLOUDFLARE_API_TOKEN,
		databaseId: config.resolved.d1DatabaseId,
	};
}

/** Micro-dollars → a fixed 4-decimal USD string (the ledger's precision). */
function usd(micros: number): string {
	return `$${(micros / 1_000_000).toFixed(4)}`;
}

/** A share as a percent, or "n/a" while nothing is measurable. */
function pct(share: number | null): string {
	return share === null ? "n/a (no data)" : `${(share * 100).toFixed(1)}%`;
}

const rawRows = z.record(z.string(), z.unknown());

// ---------------------------------------------------------------------------
// gates
// ---------------------------------------------------------------------------

program
	.command("gates")
	.description("print the roadmap gate metrics for a language and trailing window")
	.requiredOption("--lang <lang>", "the language, e.g. en")
	.option("--days <n>", "trailing window in days", "28")
	.action(async (options: Record<string, string>) => {
		try {
			const config = d1ConfigOf(resolveEnv(program.opts().env as string));
			const lang = options.lang;
			const days = Number.parseInt(options.days, 10);
			if (!Number.isInteger(days) || days <= 0) {
				throw new Error(`--days must be a positive integer, got "${options.days}"`);
			}
			const read: MetricRead = (plan) => d1Rows(config, plan, rawRows);
			const startDay = startDayFor(days, Date.now());

			const completion = await taleCompletion(read, lang, startDay);
			const progression = await chapterProgression(read, lang, startDay);
			const funnel = await checkoutPerPaywallView(read, lang, startDay);
			const paying = await payingShare(read, lang, startDayFor(30, Date.now()), Date.now());
			const returning = await returnShare(read, lang, startDay);
			const sample = await samplePlays(read, lang, startDay);

			console.log(`Gate metrics — ${lang}, last ${days} days (since ${startDay} UTC)`);
			console.log(
				`  tale completion:       ${pct(completion.share)} (${completion.completions}/${completion.starts} starts)`,
			);
			console.log(
				`  chapter-2 progression: ${pct(progression.ratio)} (${progression.chapter2Starts}/${progression.chapter1Starts} chapter-1 starts)`,
			);
			console.log(
				`  checkout per paywall:  ${funnel.perView === null ? "n/a (no data — zeros until C14/C15)" : funnel.perView.toFixed(3)} (${funnel.checkoutStarts}/${funnel.paywallViews} views)`,
			);
			console.log(
				`  paying share (30d):    ${pct(paying.share)} (${paying.paying}/${paying.listeners} listeners)`,
			);
			console.log(
				`  7-day return:          ${pct(returning.share)} (${returning.returned}/${returning.listeners} listeners)`,
			);
			console.log(
				`  voice samples (outside the gates): ${sample.starts} starts / ${sample.completions} completions (tale starts, same window: ${completion.starts})`,
			);
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// payback
// ---------------------------------------------------------------------------

const paybackLangsSql = `SELECT DISTINCT lang FROM chapter_i18n
UNION SELECT DISTINCT lang FROM language_revenue ORDER BY lang`;

program
	.command("payback")
	.description("production cost vs recorded net revenue, per language")
	.option("--lang <lang>", "one language (default: every language with content or revenue)")
	.action(async (options: Record<string, string>) => {
		try {
			const config = d1ConfigOf(resolveEnv(program.opts().env as string));
			const read: MetricRead = (plan) => d1Rows(config, plan, rawRows);
			const langs =
				options.lang ??
				(
					await d1Rows(config, { sql: paybackLangsSql, params: [] }, z.object({ lang: z.string() }))
				).map((row) => row.lang);
			if (langs.length === 0) {
				console.log("No languages with content or revenue recorded.");
				return;
			}
			for (const lang of langs) {
				const payback = await languagePayback(read, lang);
				console.log(`Payback — ${lang}`);
				console.log(`  production cost: ${usd(payback.costMicros)} (audio ledger, all versions)`);
				if (payback.months === 0) {
					console.log("  net revenue:     no revenue recorded yet");
				} else {
					console.log(
						`  net revenue:     ${usd(payback.revenueMicros)} (${payback.months} month${payback.months === 1 ? "" : "s"}, owner-recorded)`,
					);
					const net = payback.netMicros ?? 0;
					console.log(`  cumulative net:  ${net >= 0 ? "+" : "-"}${usd(Math.abs(net))}`);
				}
			}
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// rollup
// ---------------------------------------------------------------------------

program
	.command("rollup")
	.description(
		"run the nightly rollup now (verification and backfills; the cron runs the same plans)",
	)
	.action(async () => {
		try {
			const env = resolveEnv(program.opts().env as string);
			await confirmTarget(env, "run the nightly rollup");
			const config = d1ConfigOf(env);
			const now = Date.now();
			const plans = buildRollupPlans(now);
			const labels = ["rollups recomputed", "user-days refreshed", "raw events deleted"] as const;
			const results = await d1Execute(config, [...plans.statements]);
			console.log(`Rollup at ${new Date(now).toISOString()} — ${env}`);
			results.forEach((result, index) => {
				console.log(`  ${labels[index]}: ${result.meta.changes} rows`);
			});
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// revenue
// ---------------------------------------------------------------------------

program
	.command("revenue")
	.description("record a month's net revenue for a language (source 'owner')")
	.requiredOption("--lang <lang>", "the language, e.g. en")
	.requiredOption("--month <month>", "the month, YYYY-MM")
	.requiredOption("--net-usd <usd>", "net revenue in USD (e.g. 12.34)")
	.option("--note <text>", "a free-text note", "")
	.action(async (options: Record<string, string>) => {
		try {
			const env = resolveEnv(program.opts().env as string);
			await confirmTarget(env, `record ${options.lang} revenue for ${options.month}`);
			const config = d1ConfigOf(env);
			if (!/^\d{4}-\d{2}$/.test(options.month)) {
				throw new Error(`--month must be YYYY-MM, got "${options.month}"`);
			}
			const netUsd = Number(options.netUsd);
			if (!Number.isFinite(netUsd) || netUsd < 0) {
				throw new Error(`--net-usd must be a non-negative number, got "${options.netUsd}"`);
			}
			// Money is integer micro-dollars, never float (add-content-model
			// decision 4); the row upserts on its primary key, so re-recording a
			// month corrects it.
			const netMicros = Math.round(netUsd * 1_000_000);
			await d1Execute(config, {
				sql: `INSERT INTO language_revenue (month, lang, net_micros, source, note)
					VALUES (?, ?, ?, 'owner', ?)
					ON CONFLICT(month, lang) DO UPDATE SET
						net_micros = excluded.net_micros,
						note = excluded.note`,
				params: [options.month, options.lang, netMicros, options.note],
			});
			console.log(
				`Recorded ${usd(netMicros)} net revenue for ${options.lang}, ${options.month} (source owner).`,
			);
		} catch (error) {
			fail(error);
		}
	});

program.parseAsync(process.argv).catch(fail);
