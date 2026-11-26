// Seed script for task 4.6 (add-platform-foundation).
//
// Seeds idempotent demo content into D1 and uploads a generated 12-minute test MP3 into
// both R2 buckets, either against wrangler's local emulation or against the staging
// environment (remote). Run with tsx:
//
//   pnpm exec tsx scripts/seed.ts --local      (default: local D1/R2 emulation)
//   pnpm exec tsx scripts/seed.ts --staging    (wrangler env staging, --remote; needs auth)
//
// Debug flags:
//   --mp3-only   generate and verify the test MP3, print measurements, touch nothing else
//   --print-ids  print fresh ULIDs (used to pick new fixed seed ids)
//
// Idempotency: every row uses a FIXED id from SEED_IDS below; cleanup deletes those rows
// (child tables first) plus any story_i18n whose slug lives in the "seed-" namespace, then
// the inserts run. Re-running converges to the same state.
//
// Schema contract: design decision 12 (migration 0001). Snake_case columns; timestamps are
// integer milliseconds; ids are 26-char ULIDs generated in application code.
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const REPO_ROOT = join(import.meta.dirname, "..");
const WRANGLER_BIN = join(REPO_ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const TEMP_BASE = "/tmp/opencode"; // temp artifacts live here, never inside the repo

const MP3_TARGET_SECONDS = 720; // 12 minutes
const MP3_SAMPLE_RATE = 44100;
const MP3_BIT_RATE = 96_000;

type Mode = "local" | "staging";

type WranglerTarget = {
	readonly d1Database: string;
	readonly d1Flags: readonly string[];
	readonly r2Flags: readonly string[];
	readonly publicBucket: string;
	readonly privateBucket: string;
};

// Flag syntax verified against wrangler 4.168.0 --help:
// - `d1 execute <database> --file <path>`; `--local` (default) or `--remote`; `-y` answers prompts.
// - `r2 object put <bucket>/<key> --file <path> --content-type <type>`; `--local` or `--remote`.
// - `--env=staging` is the global environment flag in both commands.
const TARGETS: Record<Mode, WranglerTarget> = {
	local: {
		d1Database: "fabaluna-db",
		d1Flags: ["--local", "-y"],
		r2Flags: ["--local"],
		publicBucket: "fabaluna-public",
		privateBucket: "fabaluna-private",
	},
	staging: {
		d1Database: "fabaluna-db-staging",
		d1Flags: ["--env=staging", "--remote", "-y"],
		r2Flags: ["--env=staging", "--remote"],
		publicBucket: "fabaluna-public-staging",
		privateBucket: "fabaluna-private-staging",
	},
};

// ---------------------------------------------------------------------------
// ULID (Crockford base32, 26 chars: 10 time + 16 randomness; monotonic not required)
// ---------------------------------------------------------------------------

const ULID_ENCODING = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function generateUlid(now = Date.now()): string {
	const chars = new Array<string>(26);
	let time = now;
	for (let i = 9; i >= 0; i--) {
		chars[i] = ULID_ENCODING[time % 32];
		time = Math.floor(time / 32);
	}
	const random = globalThis.crypto.getRandomValues(new Uint8Array(10)); // 80 bits
	let bits = 0;
	let bitCount = 0;
	let index = 10;
	for (const byte of random) {
		bits = (bits << 8) | byte;
		bitCount += 8;
		while (bitCount >= 5) {
			chars[index] = ULID_ENCODING[(bits >>> (bitCount - 5)) & 31];
			index += 1;
			bitCount -= 5;
		}
	}
	return chars.join("");
}

// ---------------------------------------------------------------------------
// Fixed seed ids — frozen ULIDs; re-runs delete and re-insert exactly these rows.
// Convention: <role>-<what>[-<n>]; see SEED_IDS comments.
// ---------------------------------------------------------------------------

const SEED_IDS = {
	storyTale: "01M8C3360QWSZAFANXP5PPA1TN",
	storyBook: "01M8C3360VEQ3EVY178GFDE851",
	storyDraft: "01M8C3360V5TD92WFCY3288F1Y",
	chapterTale1: "01M8C3360VVHEV5H63T0ZW0CKS",
	chapterBook1: "01M8C3360VZHXPXRRJ9ER3ZA83",
	chapterBook2: "01M8C3360VW8QKDQS09DW0XP9M",
	chapterBook3: "01M8C3360V006YHB8YEAPDBMZN",
	chapterI18nTale1En: "01M8C3360VNTYZMJPQSMEDK0JX",
	chapterI18nBook1En: "01M8C3360WV946454PGMMAN7E0",
	chapterI18nBook2En: "01M8C3360WXGMCD027CB13RGFN",
	chapterI18nBook3En: "01M8C3360W092TSK8ER1W6F56E",
	audioTale1V1: "01M8C3360WNC8FQBJDHBXBTF5H",
	audioBook1V1: "01M8C3360WSYNBVZ6KXTSZ08NG",
	audioBook2V1: "01M8C3360W9FRQDWJH96BR5F7S",
	audioBook3V1: "01M8C3360WQQBYE07ESTKHH522",
} as const;

const SEED_STORY_IDS = [SEED_IDS.storyTale, SEED_IDS.storyBook, SEED_IDS.storyDraft];
const SEED_CHAPTER_IDS = [
	SEED_IDS.chapterTale1,
	SEED_IDS.chapterBook1,
	SEED_IDS.chapterBook2,
	SEED_IDS.chapterBook3,
];
const SEED_CHAPTER_I18N_IDS = [
	SEED_IDS.chapterI18nTale1En,
	SEED_IDS.chapterI18nBook1En,
	SEED_IDS.chapterI18nBook2En,
	SEED_IDS.chapterI18nBook3En,
];
const SEED_AUDIO_IDS = [
	SEED_IDS.audioTale1V1,
	SEED_IDS.audioBook1V1,
	SEED_IDS.audioBook2V1,
	SEED_IDS.audioBook3V1,
];

// All seed timestamps share this instant so runs stay deterministic.
const SEED_TIMESTAMP_MS = Date.parse("2026-11-26T00:00:00Z");

// ---------------------------------------------------------------------------
// Seed content
// ---------------------------------------------------------------------------

type AudioRow = {
	readonly id: string;
	readonly chapterI18nId: string;
	readonly r2Key: string;
};

const AUDIO_ROWS: readonly AudioRow[] = [
	{
		id: SEED_IDS.audioTale1V1,
		chapterI18nId: SEED_IDS.chapterI18nTale1En,
		r2Key: "en/seed-the-three-little-pigs/ch1-v1.mp3",
	},
	{
		id: SEED_IDS.audioBook1V1,
		chapterI18nId: SEED_IDS.chapterI18nBook1En,
		r2Key: "en/seed-the-wonderful-wizard-of-oz/ch1-v1.mp3",
	},
	{
		id: SEED_IDS.audioBook2V1,
		chapterI18nId: SEED_IDS.chapterI18nBook2En,
		r2Key: "en/seed-the-wonderful-wizard-of-oz/ch2-v1.mp3",
	},
	{
		id: SEED_IDS.audioBook3V1,
		chapterI18nId: SEED_IDS.chapterI18nBook3En,
		r2Key: "en/seed-the-wonderful-wizard-of-oz/ch3-v1.mp3",
	},
];

const TALE_SLUG = "seed-the-three-little-pigs";
const BOOK_SLUG = "seed-the-wonderful-wizard-of-oz";
const DRAFT_SLUG = "seed-draft-story";

const TALE_TEXT = [
	"Once upon a time three little pigs left home to build houses of their own. The first pig made his house of straw, because it was quick and easy, and the second pig made his of sticks.",
	'A hungry wolf came knocking at the straw house. "Little pig, little pig, let me in!" he called. "Not by the hair on my chinny chin chin!" answered the pig, so the wolf huffed and puffed and blew the house down.',
	"The pigs ran to their brother's house of bricks, brick by patient brick. The wolf huffed and puffed until he hadn't a breath left, and the three pigs lived safe and warm ever after.",
].join("\n\n");

const BOOK_CHAPTER_TEXTS: readonly string[] = [
	"Dorothy lived on the flat gray prairie with her Aunt Em, Uncle Henry, and her little dog Toto. One day a great cyclone carried the whole house, with Dorothy and Toto inside, up into the sky and set it down in a marvelous land.",
	"Dorothy stepped out into the sunshine and found herself among the Munchkins, who thanked her joyfully: her house had landed on the wicked Witch of the East. The good Witch of the North gave Dorothy the silver shoes and pointed her down the yellow brick road toward the Emerald City.",
	"On the yellow brick road Dorothy came to a scarecrow stuck on a pole. She pulled him down, and he asked to come along to the Emerald City, for he hoped the great Wizard Oz would give him the brains he was sure he lacked. Toto thought a friend was the best thing the road had shown them yet.",
];

// ---------------------------------------------------------------------------
// MP3 generation and verification
// ---------------------------------------------------------------------------

type Mp3Probe = {
	readonly durationS: number;
	readonly bytes: number;
	readonly channels: number;
	readonly sampleRate: number;
	readonly bitRate: number;
};

async function generateTestMp3(targetPath: string): Promise<void> {
	await run(
		"ffmpeg",
		[
			"-y",
			"-f",
			"lavfi",
			"-i",
			`anullsrc=r=${MP3_SAMPLE_RATE}:cl=mono`,
			"-t",
			String(MP3_TARGET_SECONDS),
			"-c:a",
			"libmp3lame",
			"-b:a",
			"96k",
			"-minrate",
			"96k",
			"-maxrate",
			"96k",
			"-bufsize",
			"96k",
			targetPath,
		],
		"generate 12-minute test MP3",
	);
}

async function probeMp3(path: string): Promise<Mp3Probe> {
	const stdout = await runCapture(
		"ffprobe",
		["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path],
		"probe the test MP3 with ffprobe",
	);
	const parsed = JSON.parse(stdout) as {
		format?: { duration?: string; size?: string };
		streams?: Array<{
			codec_type?: string;
			channels?: number;
			sample_rate?: string;
			bit_rate?: string;
		}>;
	};
	const format = parsed.format;
	const audio = parsed.streams?.find((stream) => stream.codec_type === "audio");
	if (!format?.duration || !format.size || !audio?.channels || !audio.sample_rate) {
		throw new Error(`could not parse ffprobe output for ${path}`);
	}
	const probe: Mp3Probe = {
		durationS: Math.round(Number.parseFloat(format.duration)),
		bytes: Number.parseInt(format.size, 10),
		channels: audio.channels,
		sampleRate: Number.parseInt(audio.sample_rate, 10),
		bitRate: Number.parseInt(audio.bit_rate ?? "0", 10),
	};
	if (Math.abs(probe.durationS - MP3_TARGET_SECONDS) > 2) {
		throw new Error(`unexpected duration ${probe.durationS}s (wanted ~${MP3_TARGET_SECONDS}s)`);
	}
	if (probe.channels !== 1) {
		throw new Error(`unexpected channel count ${probe.channels} (wanted mono)`);
	}
	if (probe.sampleRate !== MP3_SAMPLE_RATE) {
		throw new Error(`unexpected sample rate ${probe.sampleRate} (wanted ${MP3_SAMPLE_RATE})`);
	}
	if (probe.bitRate === 0 || Math.abs(probe.bitRate - MP3_BIT_RATE) > 2000) {
		throw new Error(`unexpected bit rate ${probe.bitRate} (wanted ~${MP3_BIT_RATE})`);
	}
	return probe;
}

// ---------------------------------------------------------------------------
// SQL generation (single-quote escaping; NULLs; child-first cleanup, parent-first inserts)
// ---------------------------------------------------------------------------

function sqlString(value: string): string {
	return `'${value.replaceAll("'", "''")}'`;
}

function sqlNullableString(value: string | null): string {
	return value === null ? "NULL" : sqlString(value);
}

function sqlNullableInt(value: number | null): string {
	return value === null ? "NULL" : String(value);
}

function sqlIdList(ids: readonly string[]): string {
	return ids.map(sqlString).join(", ");
}

function buildSeedSql(bytes: number, durationS: number): string {
	const ts = String(SEED_TIMESTAMP_MS);
	const pdNotes = "Seed data for the Stage 0 technical spike; not a real catalog entry.";

	// stories: free_chapters is omitted so the DEFAULT (1) applies — the tale is fully free
	// by the type rule and book chapters 2-3 are paid, which is what the spike tests need.
	const storyValues = [
		`(${sqlString(SEED_IDS.storyTale)}, 'tale', 'en', ${sqlString("seed")}, ${sqlString("seed:placeholder")}, ${sqlString(pdNotes)}, ${sqlNullableInt(3)}, ${sqlNullableInt(7)}, 'published', ${ts}, ${ts})`,
		`(${sqlString(SEED_IDS.storyBook)}, 'book', 'en', ${sqlString("seed")}, ${sqlString("seed:placeholder")}, ${sqlString(pdNotes)}, ${sqlNullableInt(4)}, ${sqlNullableInt(9)}, 'published', ${ts}, ${ts})`,
		`(${sqlString(SEED_IDS.storyDraft)}, 'tale', 'en', ${sqlString("seed")}, ${sqlString("seed:placeholder")}, ${sqlString(pdNotes)}, ${sqlNullableInt(3)}, ${sqlNullableInt(7)}, 'draft', ${ts}, ${ts})`,
	].join(",\n\t");

	const storyI18nValues = [
		`(${sqlString(SEED_IDS.storyTale)}, 'en', ${sqlString(TALE_SLUG)}, 'The Three Little Pigs', ${sqlString("Three pigs, three houses, and one very out-of-breath wolf: a retelling for bedtime.")}, ${sqlString("A seed retelling of the English fairy tale, written for the Stage 0 spike so the stream, cache and page work has real content to serve.")}, 'published', ${sqlString("seed")}, ${ts})`,
		`(${sqlString(SEED_IDS.storyBook)}, 'en', ${sqlString(BOOK_SLUG)}, 'The Wonderful Wizard of Oz', ${sqlString("A cyclone carries Dorothy and Toto to Oz; the first three chapters of the seed book.")}, ${sqlString("Seed chapters one to three, retold for the Stage 0 spike. Chapter 1 is free; chapters 2 and 3 stand in for paid audio.")}, 'published', ${sqlString("seed")}, ${ts})`,
		`(${sqlString(SEED_IDS.storyDraft)}, 'en', ${sqlString(DRAFT_SLUG)}, 'Seed Draft Story', ${sqlString("Draft summary; filled in before review.")}, ${sqlString("Draft about-this-tale text; filled in before review.")}, 'draft', ${sqlNullableString(null)}, ${sqlNullableInt(null)})`,
	].join(",\n\t");

	const chapterValues = [
		`(${sqlString(SEED_IDS.chapterTale1)}, ${sqlString(SEED_IDS.storyTale)}, 1)`,
		`(${sqlString(SEED_IDS.chapterBook1)}, ${sqlString(SEED_IDS.storyBook)}, 1)`,
		`(${sqlString(SEED_IDS.chapterBook2)}, ${sqlString(SEED_IDS.storyBook)}, 2)`,
		`(${sqlString(SEED_IDS.chapterBook3)}, ${sqlString(SEED_IDS.storyBook)}, 3)`,
	].join(",\n\t");

	const chapterTitles = [
		"Chapter 1: The House of Straw",
		"Chapter 1: The Cyclone",
		"Chapter 2: The Council with the Munchkins",
		"Chapter 3: How Dorothy Saved the Scarecrow",
	];
	const chapterI18nValues = [
		`(${sqlString(SEED_IDS.chapterI18nTale1En)}, ${sqlString(SEED_IDS.chapterTale1)}, 'en', ${sqlString(chapterTitles[0])}, ${sqlString(TALE_TEXT)}, 'published')`,
		`(${sqlString(SEED_IDS.chapterI18nBook1En)}, ${sqlString(SEED_IDS.chapterBook1)}, 'en', ${sqlString(chapterTitles[1])}, ${sqlString(BOOK_CHAPTER_TEXTS[0])}, 'published')`,
		`(${sqlString(SEED_IDS.chapterI18nBook2En)}, ${sqlString(SEED_IDS.chapterBook2)}, 'en', ${sqlString(chapterTitles[2])}, ${sqlString(BOOK_CHAPTER_TEXTS[1])}, 'published')`,
		`(${sqlString(SEED_IDS.chapterI18nBook3En)}, ${sqlString(SEED_IDS.chapterBook3)}, 'en', ${sqlString(chapterTitles[3])}, ${sqlString(BOOK_CHAPTER_TEXTS[2])}, 'published')`,
	].join(",\n\t");

	const audioValues = AUDIO_ROWS.map(
		(row) =>
			`(${sqlString(row.id)}, ${sqlString(row.chapterI18nId)}, 1, 'ready', ${sqlString(row.r2Key)}, ${bytes}, ${durationS}, 'audio/mpeg')`,
	).join(",\n\t");

	return [
		"-- cleanup, child tables first (re-runs converge to the same state)",
		`DELETE FROM audio_assets WHERE id IN (${sqlIdList(SEED_AUDIO_IDS)});`,
		`DELETE FROM chapter_i18n WHERE id IN (${sqlIdList(SEED_CHAPTER_I18N_IDS)});`,
		`DELETE FROM chapters WHERE id IN (${sqlIdList(SEED_CHAPTER_IDS)});`,
		// "seed-" is this script's slug namespace; catches stale i18n rows from older runs.
		`DELETE FROM story_i18n WHERE slug LIKE 'seed-%';`,
		`DELETE FROM stories WHERE id IN (${sqlIdList(SEED_STORY_IDS)});`,
		"",
		"-- seed rows, parent tables first",
		`INSERT INTO stories (id, type, origin_lang, source_collection, pd_source_ref, pd_notes, age_min, age_max, status, created_at, updated_at) VALUES\n\t${storyValues};`,
		`INSERT INTO story_i18n (story_id, lang, slug, title, summary, about_md, status, reviewed_by, reviewed_at) VALUES\n\t${storyI18nValues};`,
		`INSERT INTO chapters (id, story_id, number) VALUES\n\t${chapterValues};`,
		`INSERT INTO chapter_i18n (id, chapter_id, lang, title, text_md, status) VALUES\n\t${chapterI18nValues};`,
		`INSERT INTO audio_assets (id, chapter_i18n_id, version, status, r2_key, bytes, duration_s, content_type) VALUES\n\t${audioValues};`,
		"",
	].join("\n");
}

// ---------------------------------------------------------------------------
// Child processes (exit codes are checked; stdio passthrough keeps wrangler output visible)
// ---------------------------------------------------------------------------

async function spawnChild(
	command: string,
	args: readonly string[],
	captureStdout: boolean,
): Promise<string> {
	const stdout: string[] = [];
	const child = spawn(command, args, {
		cwd: REPO_ROOT, // wrangler reads ./wrangler.jsonc from here
		stdio: ["ignore", captureStdout ? "pipe" : "inherit", "inherit"],
	});
	if (child.stdout) {
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => stdout.push(chunk));
	}
	const code = await new Promise<number | null>((resolve, reject) => {
		child.on("error", reject);
		child.on("exit", (exitCode) => resolve(exitCode));
	});
	if (code !== 0) {
		throw new Error(`${command} ${args.join(" ")} failed with exit code ${code}`);
	}
	return stdout.join("");
}

// The wrangler bin is invoked with node directly so the script works regardless of PATH.
async function runWrangler(args: readonly string[], label: string): Promise<void> {
	console.log(`seed: ${label}`);
	await spawnChild(process.execPath, [WRANGLER_BIN, ...args], false);
}

async function run(command: string, args: readonly string[], label: string): Promise<void> {
	console.log(`seed: ${label}`);
	await spawnChild(command, args, false);
}

async function runCapture(
	command: string,
	args: readonly string[],
	label: string,
): Promise<string> {
	console.log(`seed: ${label}`);
	return spawnChild(command, args, true);
}

async function uploadToR2(
	target: WranglerTarget,
	bucket: string,
	key: string,
	filePath: string,
): Promise<void> {
	await runWrangler(
		[
			"r2",
			"object",
			"put",
			`${bucket}/${key}`,
			`--file=${filePath}`,
			"--content-type=audio/mpeg",
			...target.r2Flags,
		],
		`upload r2://${bucket}/${key}`,
	);
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

type CliOptions = {
	readonly mode: Mode;
	readonly mp3Only: boolean;
	readonly printIds: boolean;
};

function parseArgs(argv: readonly string[]): CliOptions {
	let mode: Mode = "local";
	let mp3Only = false;
	let printIds = false;
	let sawMode = false;
	for (const arg of argv) {
		if (arg === "--local" || arg === "--staging") {
			const next: Mode = arg === "--staging" ? "staging" : "local";
			if (sawMode && mode !== next) {
				throw new Error("--local and --staging are mutually exclusive");
			}
			mode = next;
			sawMode = true;
		} else if (arg === "--mp3-only") {
			mp3Only = true;
		} else if (arg === "--print-ids") {
			printIds = true;
		} else {
			throw new Error(
				`unknown argument: ${arg} (supported: --local, --staging, --mp3-only, --print-ids)`,
			);
		}
	}
	return { mode, mp3Only, printIds };
}

function printFreshIds(): void {
	for (const [name, id] of Object.entries(SEED_IDS)) {
		console.log(`${name}\t${id}`);
	}
	console.log(`fresh story id:\t${generateUlid()}`);
}

async function main(): Promise<void> {
	const options = parseArgs(process.argv.slice(2));
	if (options.printIds) {
		printFreshIds();
		return;
	}

	await mkdir(TEMP_BASE, { recursive: true });
	const tempDir = await mkdtemp(join(TEMP_BASE, "fabaluna-seed-"));
	console.log(`seed: temp directory ${tempDir}`);

	try {
		const mp3Path = join(tempDir, "seed-audio.mp3");
		await generateTestMp3(mp3Path);
		const probe = await probeMp3(mp3Path);
		console.log(
			`seed: measured MP3 — ${probe.durationS}s, ${probe.bytes} bytes, ${probe.channels}ch, ` +
				`${probe.sampleRate} Hz, ~${probe.bitRate} bps`,
		);

		if (options.mp3Only) {
			console.log("seed: --mp3-only, skipping D1 and R2");
			return;
		}

		const target = TARGETS[options.mode];
		console.log(
			`seed: target ${options.mode} (D1 ${target.d1Database}, buckets ${target.publicBucket}/${target.privateBucket})`,
		);

		const sqlPath = join(tempDir, "seed.sql");
		await writeFile(sqlPath, buildSeedSql(probe.bytes, probe.durationS), "utf8");
		await runWrangler(
			["d1", "execute", target.d1Database, `--file=${sqlPath}`, ...target.d1Flags],
			"apply seed SQL to D1",
		);

		// Every seed key is uploaded to both buckets: r2_key does not encode the bucket,
		// the stream handler decides public vs private by rule, and this keeps both the
		// free-redirect path and the paid-range path working for all four rows.
		for (const row of AUDIO_ROWS) {
			await uploadToR2(target, target.publicBucket, row.r2Key, mp3Path);
			await uploadToR2(target, target.privateBucket, row.r2Key, mp3Path);
		}

		console.log(
			`seed: done — 3 stories, 4 chapters, 4 chapter_i18n, 4 audio_assets, ` +
				`${AUDIO_ROWS.length * 2} R2 uploads`,
		);
		await rm(tempDir, { recursive: true, force: true });
	} catch (error) {
		console.error(
			`seed: failed — temp artifacts kept at ${tempDir}:`,
			error instanceof Error ? error.message : error,
		);
		process.exit(1);
	}
}

main().catch((error: unknown) => {
	console.error("seed: failed:", error instanceof Error ? error.message : error);
	process.exit(1);
});
