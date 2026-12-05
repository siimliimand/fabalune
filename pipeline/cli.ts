#!/usr/bin/env node

// The pipeline CLI (add-pipeline-cli task 1.7, plan §7.7's nine commands +
// the `cast` helper). Every command takes `--env staging|production`
// (default staging) and reads the git-ignored `.env.pipeline`.
//
// The one-way import rule (pipeline/README.md): nothing under src/ imports
// this file or anything else under pipeline/.

import { readFileSync } from "node:fs";
import { Command } from "commander";
import {
	buildContext,
	buildOfflineContext,
	getElevenlabs,
	type PipelineIo,
	requireManifest,
} from "./context";
import { confirmMutation, fail, parseSlugArg, resolveEnv } from "./env";
import { readManifest } from "./io/manifest";
import { prepareMusic } from "./io/music-config";
import { dirStateStore } from "./io/store";
import { approveBookends, runBookends } from "./steps/bookends";
import { listCast, listVoices, setCastMember, setVoice } from "./steps/cast";
import { approveCover, backfillCoverSizes, publishCover, runCover } from "./steps/cover";
import { uploadDictionary } from "./steps/dictionary";
import { runLocalize } from "./steps/localize";
import { runMaster } from "./steps/master";
import { runPublish } from "./steps/publish";
import { runQa } from "./steps/qa";
import { runRenameSlug } from "./steps/rename-slug";
import { runRetell } from "./steps/retell";
import { runSampleApprove, runSampleCut } from "./steps/sample";
import { runScript } from "./steps/script";
import { runSource } from "./steps/source";
import { formatStatus, runStatus } from "./steps/status";
import { DEFAULT_VOICE_MODE, runVoice } from "./steps/voice";

const program = new Command();

program
	.name("pnpm pipeline")
	.description(
		"The Fabaluna content pipeline: a public-domain source to a published, narrated episode.",
	)
	.option("--env <env>", "target environment (staging|production)", "staging")
	.option(
		"--state-dir <dir>",
		"read/write manifests in a local directory instead of the private bucket (offline runs, the dry-run demo)",
	)
	.option(
		"--yes",
		"confirm a mutating command against --env production when stdin is not a terminal (a terminal always asks you to type the environment name)",
	);

function context(): PipelineIo {
	const env = resolveEnv(program.opts().env as string);
	const io = buildContext(env);
	const stateDir = program.opts().stateDir as string | undefined;
	if (stateDir) {
		io.state = dirStateStore(stateDir);
	}
	return io;
}

/**
 * Production safety: every MUTATING command confirms a production target
 * (type "production" in a terminal, or --yes when not interactive).
 */
async function confirmTarget(action: string): Promise<void> {
	const env = resolveEnv(program.opts().env as string);
	await confirmMutation(env, action, { yes: Boolean(program.opts().yes) });
}

// ---------------------------------------------------------------------------
// source <slug> --url <pd-url>
// ---------------------------------------------------------------------------

function parseRestrictions(values: readonly string[]): Array<{ lang: string; untilMs: number }> {
	return values.map((value) => {
		const [lang, until] = value.split("=", 2);
		if (!lang || !until) {
			throw new Error(`--restrict expects lang=until (ISO date or epoch ms), got "${value}"`);
		}
		const ms = /^\d+$/.test(until) ? Number(until) : Date.parse(until);
		if (!Number.isFinite(ms)) {
			throw new Error(`--restrict could not parse "${until}" as a date`);
		}
		return { lang, untilMs: ms };
	});
}

program
	.command("source")
	.description("fetch the PD source text, record the reference, create the story draft")
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.option("--url <url>", "the public-domain source URL to fetch")
	.option(
		"--file <path>",
		"a pre-downloaded source file (offline path; provenance still records --ref)",
	)
	.requiredOption("--collection <name>", "the source anthology (source_collection)")
	.requiredOption("--ref <ref>", "the specific source reference (pd_source_ref)")
	.option("--author <name>", "the original author (omit for folk/anonymous tales)")
	.option(
		"--notes <text>",
		"PD notes",
		"Imported via the pipeline from a verified public-domain source.",
	)
	.option("--ages <min-max>", "target age range", "3-7")
	.option("--kind <kind>", "tale or book", "tale")
	.option("--free-chapters <n>", "free chapters (paid beyond this)", "1")
	.option("--chapters <n>", "chapters to create at source", "1")
	.option("--origin-lang <lang>", "the origin language", "en")
	.option(
		"--restrict <lang=until>",
		"add a per-market restriction (repeatable)",
		(value: string, previous: string[]) => [...previous, value],
		[] as string[],
	)
	.action(async (slug: string, options: Record<string, string | string[]>) => {
		try {
			if (!options.url && !options.file) {
				throw new Error("source needs --url <pd-url> or --file <path> (one of them)");
			}
			await confirmTarget(`source ${slug}`);
			const io = context();
			const [ageMin, ageMax] = String(options.ages).split("-").map(Number);
			const manifest = await runSource(io, {
				slug,
				url: options.url ? String(options.url) : undefined,
				file: options.file ? String(options.file) : undefined,
				collection: String(options.collection),
				ref: String(options.ref),
				author: options.author ? String(options.author) : null,
				notes: String(options.notes),
				ageMin,
				ageMax,
				kind: String(options.kind) === "book" ? "book" : "tale",
				freeChapters: Number(options.freeChapters),
				chapters: Number(options.chapters),
				originLang: String(options.originLang),
				restrictions: parseRestrictions(options.restrict as string[]),
			});
			console.log(
				`source: done — story ${manifest.storyId}, ${manifest.rowIds.chapterIds ? Object.keys(manifest.rowIds.chapterIds).length : 1} chapter(s) in draft.`,
			);
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// retell <slug>
// ---------------------------------------------------------------------------

program
	.command("retell")
	.description(
		"LLM retelling to the story bible → local draft; --apply lands the owner-edited draft",
	)
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.option("--lang <lang>", "the language to retell (the origin language)", "en")
	.option("--apply", "apply the edited draft to D1 (the similarity gate runs here)")
	.option(
		"--edited-by <name>",
		"record the about-block editor (required before localize/script/voice)",
	)
	.action(async (slug: string, options: { lang: string; apply?: boolean; editedBy?: string }) => {
		try {
			await confirmTarget(`retell ${slug}`);
			const io = context();
			const manifest = await requireManifest(io, slug, options.lang);
			const result = await runRetell(io, manifest, {
				apply: options.apply ?? false,
				editedBy: options.editedBy ?? null,
			});
			if ("draftPath" in result) {
				console.log(
					`retell: draft written to ${result.draftPath} — edit it, then run with --apply.`,
				);
				for (const flag of result.lengthFlags) {
					console.log(
						`  chapter ${flag.number}: ${flag.words} words ${flag.ok ? "within" : "OUTSIDE"} ${flag.range[0]}–${flag.range[1]}`,
					);
				}
			} else {
				console.log(`retell: applied ${result.updatedChapters} chapter(s).`);
				for (const flag of result.similarityFlags) {
					console.log(`  SIMILARITY FLAG chapter ${flag.number}: ${flag.note}`);
				}
				if (result.textVersionBumps.length > 0) {
					console.log(`  text_version bumped for chapters ${result.textVersionBumps.join(", ")}`);
				}
				if (options.editedBy) {
					console.log(`  editor recorded: ${options.editedBy}`);
				}
			}
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// localize <slug> --lang de
// ---------------------------------------------------------------------------

program
	.command("localize")
	.description("localization sheet + translation draft; --apply writes the draft story_i18n")
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.requiredOption("--lang <lang>", "the target language")
	.option("--apply", "apply the edited translation draft to D1")
	.action(async (slug: string, options: { lang: string; apply?: boolean }) => {
		try {
			await confirmTarget(`localize ${slug} --lang ${options.lang}`);
			const io = context();
			const manifest = await requireManifest(io, slug, "en");
			const result = await runLocalize(io, manifest, {
				lang: options.lang,
				apply: options.apply ?? false,
			});
			if ("sheetPath" in result) {
				console.log(`localize: sheet at ${result.sheetPath}`);
				console.log(
					`localize: translation draft at ${result.translationPath} — edit both, then run with --apply --lang ${options.lang}`,
				);
			} else {
				console.log(
					`localize: applied ${result.appliedChapters} chapter(s) as a ${options.lang} draft (awaiting its native reviewer).`,
				);
			}
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// script <slug> --lang en
// ---------------------------------------------------------------------------

program
	.command("script")
	.description("speaker script from the final text + cast sheet; --apply validates and writes it")
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.requiredOption("--lang <lang>", "the language")
	.option("--chapter <n>", "the chapter number", "1")
	.option("--apply", "apply the edited script draft")
	.action(async (slug: string, options: { lang: string; chapter: string; apply?: boolean }) => {
		try {
			await confirmTarget(`script ${slug} --lang ${options.lang}`);
			const io = context();
			const manifest = await requireManifest(io, slug, options.lang);
			const chapterNumber = Number(options.chapter);
			if (options.apply) {
				const result = await runScript(io, manifest, {
					lang: options.lang,
					chapterNumber,
					apply: true,
				});
				if ("retainedKey" in result) {
					console.log(
						`script: applied chapter ${result.chapterNumber} — ${result.lines} lines, text_version ${result.textVersion}${result.versionBumped ? " (bumped)" : " (unchanged)"}, retained at ${result.retainedKey}`,
					);
				}
			} else {
				const result = await runScript(io, manifest, {
					lang: options.lang,
					chapterNumber,
					apply: false,
				});
				if ("draftPath" in result) {
					console.log(
						`script: draft at ${result.draftPath} (${result.script.lines.length} lines) — edit it, then run with --apply.`,
					);
				}
			}
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// voice <slug> --lang en
// ---------------------------------------------------------------------------

program
	.command("voice")
	.description(
		"TTS → segments (dialogue default: one continuous performance; --mode line for per-line repair)",
	)
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.requiredOption("--lang <lang>", "the language")
	.option("--chapter <n>", "the chapter number", "1")
	.option("--mode <mode>", "dialogue or line", DEFAULT_VOICE_MODE)
	.option(
		"--redo <line|all>",
		"regenerate all segments, or one line number (line mode only). Audio never regenerates silently: a line-mode run with stale finished lines stops and asks for --redo",
	)
	.option(
		"--redo-bookend <intro|outro>",
		"re-roll one bookend's audio (a QA miss named `bookend:intro` / `bookend:outro`); story segments are untouched",
	)
	.action(
		async (
			slug: string,
			options: {
				lang: string;
				chapter: string;
				mode: string;
				redo?: string;
				redoBookend?: string;
			},
		) => {
			try {
				await confirmTarget(`voice ${slug} --lang ${options.lang} (paid generation)`);
				const io = context();
				io.elevenlabs = getElevenlabs(io);
				const mode =
					options.mode === "dialogue" ? "dialogue" : options.mode === "line" ? "line" : null;
				if (!mode) {
					throw new Error(`--mode must be dialogue or line, got "${options.mode}"`);
				}
				const redo = options.redo === "all" ? "all" : options.redo ? Number(options.redo) : null;
				if (typeof redo === "number" && Number.isNaN(redo)) {
					throw new Error(`--redo expects a line number or "all", got "${options.redo}"`);
				}
				// No silent no-ops: a per-line redo is meaningless in dialogue
				// mode (there are no per-line segments) — name the fix instead.
				if (mode === "dialogue" && redo !== null && redo !== "all") {
					throw new Error(
						`--redo <line-number> only applies to --mode line — in dialogue mode re-roll the episode with \`pnpm pipeline voice ${slug} --lang ${options.lang} --redo all\`, or pass --mode line for a per-line redo`,
					);
				}
				const redoBookend = options.redoBookend;
				if (redoBookend !== undefined && redoBookend !== "intro" && redoBookend !== "outro") {
					throw new Error(`--redo-bookend must be intro or outro, got "${redoBookend}"`);
				}
				const manifest = await requireManifest(io, slug, options.lang);
				const result = await runVoice(io, manifest, {
					chapterNumber: Number(options.chapter),
					mode,
					redo,
					redoBookends: redoBookend ? [redoBookend] : undefined,
				});
				console.log(
					`voice: ${result.generated} generated, ${result.recovered} recovered (rescued uploads), ${result.skipped} skipped (unchanged), ${result.failed} failed — cost $${(result.costMicrosUsd / 1_000_000).toFixed(6)}`,
				);
				console.log(
					`voice: bookends — intro ${result.bookends.intro}, outro ${result.bookends.outro}`,
				);
				if (result.failed > 0) {
					process.exitCode = 1;
				}
			} catch (error) {
				fail(error);
			}
		},
	);

// ---------------------------------------------------------------------------
// master <slug> --lang en
// ---------------------------------------------------------------------------

program
	.command("master")
	.description(
		"merge, loudness, encode: intro + story + outro with pauses + gain → fade → two-pass loudnorm → MP3 96k mono",
	)
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.requiredOption("--lang <lang>", "the language")
	.option("--chapter <n>", "the chapter number", "1")
	.action(async (slug: string, options: { lang: string; chapter: string }) => {
		try {
			await confirmTarget(`master ${slug} --lang ${options.lang}`);
			const io = context();
			const manifest = await requireManifest(io, slug, options.lang);
			const result = await runMaster(io, manifest, { chapterNumber: Number(options.chapter) });
			console.log(
				`master: ${result.durationS.toFixed(2)} s, ${(result.bytes / 1024).toFixed(0)} KiB — measurement ${result.lufs.toFixed(1)} LUFS / ${result.truePeakDbtp.toFixed(2)} dBTP (qa re-measures the output)`,
			);
			console.log(`master: ${result.timings.length} line timings recorded`);
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// qa <slug> --lang en
// ---------------------------------------------------------------------------

program
	.command("qa")
	.description("Scribe transcription vs script, loudness and duration re-checks")
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.requiredOption("--lang <lang>", "the language")
	.option("--chapter <n>", "the chapter number", "1")
	.action(async (slug: string, options: { lang: string; chapter: string }) => {
		try {
			await confirmTarget(`qa ${slug} --lang ${options.lang} (paid transcription)`);
			const io = context();
			io.elevenlabs = getElevenlabs(io);
			const manifest = await requireManifest(io, slug, options.lang);
			const result = await runQa(io, manifest, { chapterNumber: Number(options.chapter) });
			console.log(
				`qa: WER ${(result.werRate * 100).toFixed(1)}%, ${result.missingSentenceCount} missing sentence(s), ${result.measuredLufs?.toFixed(1)} LUFS / ${result.measuredTruePeakDbtp?.toFixed(2)} dBTP — ${result.passed ? "PASSED" : "FAILED"}`,
			);
			for (const failure of result.failures) {
				console.log(
					`  ✗ ${failure.kind}: ${failure.detail}${failure.lines?.length ? ` (lines ${failure.lines.join(", ")})` : ""}${failure.bookends?.length ? ` (re-roll: --redo-bookend ${failure.bookends.join(" / --redo-bookend ")})` : ""}`,
				);
			}
			if (!result.passed) {
				process.exitCode = 1;
			}
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// publish <slug> --lang en
// ---------------------------------------------------------------------------

program
	.command("publish")
	.description(
		"gates → D1 writes → R2 placement → revalidate; --dry-run evaluates the gates and writes nothing",
	)
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.requiredOption("--lang <lang>", "the language")
	.option("--edited-by <name>", "record the about-block editor")
	.option("--approved-by <name>", "record the audio listener approval")
	.option(
		"--reviewed-by <name>",
		"record the native reviewer's sign-off (reviewed_by/at) → the version publishes as indexable `published`; without it (and without an earlier recorded review) it publishes as `beta` (noindex)",
	)
	.option("--allow-out-of-range", "record the length override (editorial-format out-of-range)")
	.option("--dry-run", "evaluate the publish gates without writing")
	.action(
		async (
			slug: string,
			options: {
				lang: string;
				editedBy?: string;
				approvedBy?: string;
				reviewedBy?: string;
				allowOutOfRange?: boolean;
				dryRun?: boolean;
			},
		) => {
			try {
				if (!options.dryRun) {
					await confirmTarget(`publish ${slug} --lang ${options.lang}`);
				}
				const io = context();
				const manifest = await requireManifest(io, slug, options.lang);
				const result = await runPublish(io, manifest, {
					lang: options.lang,
					editedBy: options.editedBy ?? null,
					approvedBy: options.approvedBy ?? null,
					reviewedBy: options.reviewedBy ?? null,
					allowOutOfRange: options.allowOutOfRange ?? false,
					dryRun: options.dryRun ?? false,
				});
				if (result.refused) {
					console.error(`publish: REFUSED — ${result.gates.length} gate(s) not met:`);
					for (const refusal of result.gates) {
						console.error(`  ✗ [${refusal.gate}] ${refusal.detail}`);
					}
					process.exitCode = 1;
					return;
				}
				const statusLine =
					result.versionStatus === "published"
						? `published (reviewed by ${result.reviewedBy})`
						: "BETA — noindex, beta label, out of sitemap/feed/alternates (no reviewer sign-off recorded; pass --reviewed-by <name> once the native reviewer approves)";
				if (result.pendingAudioChapters.length > 0) {
					console.warn(
						`  note: chapter(s) ${result.pendingAudioChapters.join(", ")} are mastered but have no QA verdict — published without new audio (run qa, then publish again)`,
					);
				}
				if (options.dryRun) {
					console.log(
						`publish (dry run): all gates pass — no writes performed (${result.mode} mode); the version would be ${statusLine}.`,
					);
					return;
				}
				console.log(`publish: ${options.lang} version is ${statusLine}.`);
				console.log(
					`publish: done (${result.mode}) — ${result.assetRows.length} audio asset(s), ${result.purgedTags.length} cache tags, sitemap rides the dynamic route.`,
				);
				for (const asset of result.assetRows) {
					console.log(
						`  ch${asset.chapterNumber} v${asset.version}: ${asset.r2Key} (${(asset.bytes / 1024).toFixed(0)} KiB, ${asset.durationS} s)`,
					);
				}
			} catch (error) {
				fail(error);
			}
		},
	);

// ---------------------------------------------------------------------------
// cover (add-story-covers — a separate track; never blocks publish)
// ---------------------------------------------------------------------------

/** `--episode 3` or `--episodes 1-5` → the episode list; none → the story/book cover. */
function parseEpisodes(options: { episode?: string; episodes?: string }): Array<number | null> {
	if (options.episode && options.episodes) {
		throw new Error("pass --episode or --episodes, not both");
	}
	if (options.episode) {
		const n = Number(options.episode);
		if (!Number.isInteger(n) || n < 1) {
			throw new Error(`--episode must be a positive integer, got "${options.episode}"`);
		}
		return [n];
	}
	if (options.episodes) {
		const match = options.episodes.match(/^(\d+)-(\d+)$/);
		if (!match || Number(match[1]) < 1 || Number(match[2]) < Number(match[1])) {
			throw new Error(`--episodes must look like 1-5, got "${options.episodes}"`);
		}
		const list: number[] = [];
		for (let n = Number(match[1]); n <= Number(match[2]); n++) {
			list.push(n);
		}
		return list;
	}
	return [null];
}

program
	.command("cover")
	.description(
		"generate a cover candidate (brief → image → title check → alt draft); --approve records the approval and publishes it when the language version is live",
	)
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.requiredOption("--lang <lang>", "the cover's language (the title is rendered in it)")
	.option("--episode <n>", "a book episode's cover instead of the book cover")
	.option("--episodes <range>", "several book episodes, e.g. 1-5")
	.option("--redo", "generate a NEW candidate even though one exists (costs money)")
	.option("--approve", "approve the current candidate (bound to its sha256)")
	.option("--approved-by <name>", "the person approving against the trademark checklist")
	.option("--alt <text>", "the alt text (otherwise the edited work-folder draft is used)")
	.option(
		"--backfill-sizes",
		"upload any size file missing for an already published cover (no D1 change, no cost)",
	)
	.option("--dry-run", "show the prompt and the cost estimate; no provider calls, no writes")
	.action(
		async (
			slug: string,
			options: {
				lang: string;
				episode?: string;
				episodes?: string;
				redo?: boolean;
				backfillSizes?: boolean;
				approve?: boolean;
				approvedBy?: string;
				alt?: string;
				dryRun?: boolean;
			},
		) => {
			try {
				const episodes = parseEpisodes(options);
				if (options.approve && options.redo) {
					throw new Error("--approve and --redo cannot be combined");
				}
				if (options.approve && episodes.length > 1 && options.alt) {
					throw new Error("--alt applies to one cover; edit each work-folder draft for a batch");
				}
				if (!options.dryRun) {
					await confirmTarget(`cover ${slug} --lang ${options.lang}`);
				}
				const io = context();
				let manifest = await requireManifest(io, slug, options.lang);
				if (options.backfillSizes) {
					for (const episode of episodes) {
						const result = await backfillCoverSizes(io, manifest, {
							episode,
							dryRun: options.dryRun ?? false,
						});
						console.log(
							`cover ${slug}${episode ? ` e${episode}` : ""} [${options.lang}]: ${result.uploaded.length} file(s) ${options.dryRun ? "would be " : ""}uploaded, ${result.present.length} already present`,
						);
					}
					return;
				}
				for (const episode of episodes) {
					const label = episode
						? `${slug} [${options.lang}] episode ${episode}`
						: `${slug} [${options.lang}]`;
					if (options.approve) {
						const { manifest: approved, approval } = await approveCover(io, manifest, {
							episode,
							approvedBy: options.approvedBy ?? "",
							alt: options.alt ?? null,
						});
						manifest = approved;
						console.log(
							`cover ${label}: approved v${approval.version} (sha256 ${approval.sha256.slice(0, 12)}…) by ${approval.approvedBy}\n  alt: ${approval.alt}`,
						);
						const placed = await publishCover(io, manifest, episode);
						if (placed) {
							manifest = await requireManifest(io, slug, options.lang);
							console.log(
								`  published v${placed.version}: ${placed.keys.length} files, revalidated ${placed.paths.join(", ")}`,
							);
						} else {
							console.log("  not live yet — `publish` will place it with the language version");
						}
						continue;
					}
					const result = await runCover(io, manifest, {
						episode,
						redo: options.redo ?? false,
						dryRun: options.dryRun ?? false,
					});
					manifest = await requireManifest(io, slug, options.lang);
					console.log(
						`cover ${label}: ${result.status}${result.version ? ` v${result.version}` : ""}${result.fallback ? " (title drawn in code)" : ""}`,
					);
					for (const note of result.notes) {
						console.log(`  ${note}`);
					}
					if (options.dryRun && result.prompt) {
						console.log(`\n--- prompt ---\n${result.prompt}\n--------------`);
					}
					if (result.imagePath) {
						console.log(`  image: ${result.imagePath}`);
					}
					if (result.alt) {
						console.log(`  alt draft (${result.altPath}): ${result.alt}`);
					}
					if (result.status === "generated") {
						console.log(
							`  cost: $${(result.costMicros / 1_000_000).toFixed(4)} over ${result.attempts} attempt(s)`,
						);
					}
					console.log("  check against the trademark checklist before approving:");
					for (const check of result.trademarkChecks.length > 0
						? result.trademarkChecks
						: ["(generic rules only)"]) {
						console.log(`    - ${check}`);
					}
					if (episode && episode > 1) {
						console.log(
							`  compare with: pipeline/work/${slug}/cover.${options.lang}.e${String(episode - 1).padStart(2, "0")}.v*.png`,
						);
					}
				}
			} catch (error) {
				fail(error);
			}
		},
	);

// ---------------------------------------------------------------------------
// bookends (add-audio-bookends — spoken intro and outro, per episode)
// ---------------------------------------------------------------------------

program
	.command("bookends")
	.description(
		"draft the spoken intro and outro of each episode from the approved text (pipeline/work/<slug>/bookends.<lang>.json); --approve records the approval",
	)
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.requiredOption("--lang <lang>", "the language of the intro and outro")
	.option("--episode <n>", "one book episode (default: every chapter)")
	.option("--episodes <range>", "several book episodes, e.g. 1-5")
	.option("--redo", "draft again even though a draft exists (overwrites your edits)")
	.option("--approve", "approve the drafts (bound to the exact text)")
	.option("--approved-by <name>", "the person approving (the native reviewer for non-English)")
	.option("--dry-run", "show the prompt and the cost estimate; no provider calls, no writes")
	.action(
		async (
			slug: string,
			options: {
				lang: string;
				episode?: string;
				episodes?: string;
				redo?: boolean;
				approve?: boolean;
				approvedBy?: string;
				dryRun?: boolean;
			},
		) => {
			try {
				const parsed = parseEpisodes(options);
				const episodes = parsed.every((n) => n === null) ? null : (parsed as number[]);
				if (options.approve && (options.redo || options.dryRun)) {
					throw new Error("--approve cannot be combined with --redo or --dry-run");
				}
				if (!options.dryRun) {
					await confirmTarget(`bookends ${slug} --lang ${options.lang}`);
				}
				const io = context();
				const manifest = await requireManifest(io, slug, options.lang);
				if (options.approve) {
					const { approved } = await approveBookends(io, manifest, {
						episodes,
						approvedBy: options.approvedBy ?? "",
					});
					for (const item of approved) {
						console.log(
							`bookends ch${item.chapter}: approved (sha256 ${item.digest.slice(0, 12)}…) by ${options.approvedBy}`,
						);
						for (const warning of item.warnings) {
							console.log(`  warning: ${warning}`);
						}
					}
					return;
				}
				const { result } = await runBookends(io, manifest, {
					episodes,
					redo: options.redo ?? false,
					dryRun: options.dryRun ?? false,
				});
				for (const chapter of result.chapters) {
					console.log(`bookends ch${chapter.chapter} (${chapter.position}): ${chapter.status}`);
					if (chapter.intro !== null) {
						console.log(`  intro: ${chapter.intro}\n  outro: ${chapter.outro}`);
					}
					for (const problem of chapter.problems) {
						console.log(`  PROBLEM (blocks --approve): ${problem}`);
					}
					for (const warning of chapter.warnings) {
						console.log(`  warning: ${warning}`);
					}
				}
				for (const note of result.notes) {
					console.log(note);
				}
				if (options.dryRun && result.prompt) {
					console.log(`\n--- prompt (first episode) ---\n${result.prompt}\n--------------`);
				}
				if (!options.dryRun) {
					console.log(
						`cost: $${(result.costMicros / 1_000_000).toFixed(4)}\nedit ${result.workFile}, then run with --approve --approved-by <name>`,
					);
				}
			} catch (error) {
				fail(error);
			}
		},
	);

// ---------------------------------------------------------------------------
// rename-slug
// ---------------------------------------------------------------------------

program
	.command("rename-slug")
	.description(
		"pre-launch only: give a language version its own address slug (copies covers, updates D1, purges caches, then removes the old covers)",
	)
	.argument("<old-slug>", "the version's current slug", parseSlugArg)
	.argument("<new-slug>", "the new slug in that language", parseSlugArg)
	.requiredOption("--lang <lang>", "the language")
	.option("--dry-run", "list what would be copied and write nothing")
	.action(async (oldSlug: string, newSlug: string, options: { lang: string; dryRun?: boolean }) => {
		try {
			if (!options.dryRun) {
				await confirmTarget(`rename-slug ${oldSlug} → ${newSlug} --lang ${options.lang}`);
			}
			const result = await runRenameSlug(context(), {
				lang: options.lang,
				oldSlug,
				newSlug,
				dryRun: options.dryRun ?? false,
			});
			console.log(
				result.alreadyRenamed
					? `rename-slug: ${newSlug} is already the ${options.lang} slug of ${result.storyId}`
					: `rename-slug: ${oldSlug} → ${newSlug} (${options.lang}); ${result.copiedCovers.length} cover file(s) ${options.dryRun ? "would be " : ""}copied`,
			);
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// status
// ---------------------------------------------------------------------------

program
	.command("status")
	.description("what is waiting at which step, and what it has cost")
	.action(async () => {
		try {
			// The global --state-dir switches to the offline store (no R2, no
			// credentials needed) — commander routes it to program.opts().
			const stateDir = program.opts().stateDir as string | undefined;
			const io = stateDir ? buildOfflineContext(stateDir) : context();
			console.log(formatStatus(await runStatus(io)));
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// cast
// ---------------------------------------------------------------------------

const cast = program.command("cast").description("voices and story_cast management");

cast
	.command("set-voice")
	.description("add or update a voice row (idempotent by provider + provider voice id)")
	.requiredOption("--provider <name>", "the provider (elevenlabs)")
	.requiredOption("--provider-voice-id <id>", "the provider's voice id")
	.requiredOption("--lang <lang>", "the voice's language")
	.requiredOption("--display-name <name>", "display name")
	.option(
		"--settings-json <json>",
		"voice settings JSON (stability/similarityBoost/style/useSpeakerBoost, optional gain_db)",
	)
	.action(async (options: Record<string, string | null>) => {
		try {
			await confirmTarget("cast set-voice");
			const io = context();
			const result = await setVoice(io, {
				provider: String(options.provider),
				providerVoiceId: String(options.providerVoiceId),
				lang: String(options.lang),
				displayName: String(options.displayName),
				settingsJson: options.settingsJson ? String(options.settingsJson) : null,
			});
			console.log(`cast: voice ${result.id} saved.`);
		} catch (error) {
			fail(error);
		}
	});

cast
	.command("list-voices")
	.description("list voices (optionally per language)")
	.option("--lang <lang>", "filter by language")
	.action(async (options: { lang?: string }) => {
		try {
			const io = context();
			const voices = await listVoices(io, options.lang ?? null);
			for (const voice of voices) {
				console.log(
					`${voice.id}  ${voice.provider}:${voice.providerVoiceId}  ${voice.lang}  ${voice.displayName}`,
				);
			}
			if (voices.length === 0) {
				console.log("no voices — add one with `cast set-voice`.");
			}
		} catch (error) {
			fail(error);
		}
	});

cast
	.command("set")
	.description("assign a story character to a voice for one language")
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.requiredOption("--lang <lang>", "the language")
	.requiredOption("--character <name>", "the speaker label the script uses")
	.requiredOption("--voice-id <id>", "the voices.id (see `cast list-voices`)")
	.action(async (slug: string, options: { lang: string; character: string; voiceId: string }) => {
		try {
			await confirmTarget(`cast set ${slug}`);
			const io = context();
			const manifest = await readManifest(io.state, slug, options.lang);
			const storyId = manifest?.storyId;
			if (!storyId) {
				// Cast can be set before source when the D1 row exists; resolve by slug.
				throw new Error(
					`no pipeline state for ${slug} — run source first (cast keys off the story id)`,
				);
			}
			await setCastMember(io, {
				storyId,
				lang: options.lang,
				character: options.character,
				voiceId: options.voiceId,
			});
			console.log(`cast: ${options.character} → ${options.voiceId} for ${slug} (${options.lang}).`);
		} catch (error) {
			fail(error);
		}
	});

cast
	.command("list")
	.description("list a story's cast for a language")
	.argument("<slug>", "the story's URL slug (lowercase letters, digits, hyphens)", parseSlugArg)
	.requiredOption("--lang <lang>", "the language")
	.action(async (slug: string, options: { lang: string }) => {
		try {
			const io = context();
			const manifest = await readManifest(io.state, slug, options.lang);
			if (!manifest) {
				throw new Error(`no pipeline state for ${slug} (${options.lang}) — run source first`);
			}
			const rows = await listCast(io, manifest.storyId, options.lang);
			for (const row of rows) {
				console.log(`${row.character}  →  ${row.displayName} (${row.providerVoiceId})`);
			}
			if (rows.length === 0) {
				console.log(`no cast for ${slug} (${options.lang}) — add members with \`cast set\`.`);
			}
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// voice dictionary (pronunciation lists per language)
// ---------------------------------------------------------------------------

program
	.command("dictionary")
	.description(
		"upload a pronunciation dictionary (PLS) for a language; it applies to every later generation",
	)
	.argument("<file>", "the PLS/XML file")
	.requiredOption("--lang <lang>", "the language the dictionary is for")
	.option("--name <name>", "a name for the dictionary (defaults to fabaluna-<lang>)")
	.action(async (file: string, options: { lang: string; name?: string }) => {
		try {
			await confirmTarget(`dictionary --lang ${options.lang}`);
			const io = context();
			io.elevenlabs = getElevenlabs(io);
			const result = await uploadDictionary(io, {
				lang: options.lang,
				name: options.name ?? `fabaluna-${options.lang}`,
				plsContents: readFileSync(file, "utf8"),
			});
			console.log(
				`dictionary: ${options.lang} → ${result.pronunciationDictionaryId} v${result.versionId} (stored; applies to future voice runs).`,
			);
		} catch (error) {
			fail(error);
		}
	});

// ---------------------------------------------------------------------------
// music --file <path> --source … --licence … (the bedtime loop, once)
// ---------------------------------------------------------------------------

program
	.command("music")
	.description(
		"prepare the shared bedtime music: seamless loop (equal-power crossfade), −24 LUFS / ≤ −1.5 dBTP, MP3 128k stereo → public music/bedtime-v<n>.mp3; source + provenance kept private; writes pipeline/music/bedtime.json and src/lib/player/bedtime-music.json",
	)
	.requiredOption("--file <path>", "the source audio file (mp3, wav, flac, m4a, ogg, opus)")
	.requiredOption("--source <text>", "where the track came from (URL, shop, artist)")
	.requiredOption(
		"--licence <text>",
		"the licence — it must permit commercial use and podcast distribution",
	)
	.option("--licence-url <url>", "the licence text's URL")
	.option("--attribution <text>", "the credit line the licence requires")
	.option("--dry-run", "build and measure the loop; upload and write nothing")
	.action(
		async (options: {
			file: string;
			source: string;
			licence: string;
			licenceUrl?: string;
			attribution?: string;
			dryRun?: boolean;
		}) => {
			try {
				if (!options.dryRun) {
					await confirmTarget("music (public upload)");
				}
				const io = context();
				const result = await prepareMusic(io, {
					file: options.file,
					source: options.source,
					licence: options.licence,
					licenceUrl: options.licenceUrl ?? null,
					attribution: options.attribution ?? null,
					dryRun: Boolean(options.dryRun),
				});
				const { config } = result;
				console.log(
					`music: v${config.version} ${config.publicKey} — loop ${config.durationS.toFixed(1)} s, ${config.lufs.toFixed(1)} LUFS / ${config.truePeakDbtp.toFixed(2)} dBTP${result.unchanged && result.uploaded ? " (already recorded — uploaded the same version to this environment)" : result.unchanged ? " (unchanged: same source and settings, nothing uploaded)" : options.dryRun ? " (dry run: nothing uploaded or written)" : " — uploaded; commit pipeline/music/bedtime.json and src/lib/player/bedtime-music.json, then deploy the site"}`,
				);
			} catch (error) {
				fail(error);
			}
		},
	);

// ---------------------------------------------------------------------------
// sample cut | approve (add-voice-sample — the home page's voice sample)
// ---------------------------------------------------------------------------

const sample = program
	.command("sample")
	.description("the home page's voice sample: cut a 30–45 s excerpt, listen, approve");

sample
	.command("cut")
	.description(
		"cut a draft sample from a published, approved episode: proposes the most dialogue-rich 30–45 s window from the recorded speaker timings when --start/--end are omitted (explicit offsets snap to segment boundaries); refuses unapproved narrations and unpublished versions; measures against the episode bar; uploads to the public bucket",
	)
	.requiredOption("--lang <lang>", "the language of the sample")
	.requiredOption("--asset <audioAssetId>", "the published episode (audio_assets.id) to cut from")
	.option("--start <ms>", "window start in milliseconds (needs --end)")
	.option("--end <ms>", "window end in milliseconds (needs --start)")
	.option(
		"--pick <1|2|3>",
		"when the timings record no story-internal boundaries (a dialogue master), which of the three evenly spaced body candidates to cut (default: 2, the middle)",
	)
	.action(
		async (options: {
			lang: string;
			asset: string;
			start?: string;
			end?: string;
			pick?: string;
		}) => {
			try {
				const parseMs = (name: string, value: string | undefined): number | null => {
					if (value === undefined) {
						return null;
					}
					const ms = Number(value);
					if (!Number.isInteger(ms) || ms < 0) {
						throw new Error(
							`${name} must be a non-negative integer (milliseconds), got "${value}"`,
						);
					}
					return ms;
				};
				const startMs = parseMs("--start", options.start);
				const endMs = parseMs("--end", options.end);
				let pick: number | undefined;
				if (options.pick !== undefined) {
					pick = Number(options.pick);
					if (![1, 2, 3].includes(pick)) {
						throw new Error(`--pick must be 1, 2 or 3, got "${options.pick}"`);
					}
				}
				await confirmTarget(`sample cut --lang ${options.lang} --asset ${options.asset}`);
				const io = context();
				const result = await runSampleCut(io, {
					lang: options.lang,
					assetId: options.asset,
					startMs,
					endMs,
					pick,
				});
				console.log(
					`sample: ${result.id} (${options.lang}, draft) — ${result.durationS} s [${result.startMs}–${result.endMs} ms], ${result.lufs.toFixed(1)} LUFS / ${result.truePeakDbtp.toFixed(2)} dBTP, ${(result.bytes / 1024).toFixed(0)} KiB`,
				);
				console.log(`  key: ${result.r2Key}`);
				console.log(
					`  listen to it, then: pnpm pipeline sample approve ${result.id} --by <name>${program.opts().env === "production" ? " --env production" : ""}`,
				);
			} catch (error) {
				fail(error);
			}
		},
	);

sample
	.command("approve")
	.description(
		"record who listened and make the draft sample live; the language's previous live sample is retired in the same batch and the home page cache is purged",
	)
	.argument("<id>", "the draft sample's id (printed by `sample cut`)")
	.requiredOption("--by <name>", "the person who listened and approved")
	.action(async (id: string, options: { by: string }) => {
		try {
			await confirmTarget(`sample approve ${id}`);
			const io = context();
			const result = await runSampleApprove(io, { id, approvedBy: options.by });
			console.log(`sample: ${result.id} is live for ${result.lang}, approved by ${options.by}.`);
			console.log(
				result.retiredPrevious
					? `  the previous live ${result.lang} sample was retired`
					: `  no previous live ${result.lang} sample to retire`,
			);
			console.log(`  the ${result.lang} home page cache was purged.`);
		} catch (error) {
			fail(error);
		}
	});

program.parseAsync(process.argv).catch((error: unknown) => {
	console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
});
