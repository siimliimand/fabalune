// Seed script for task 4.6 (add-platform-foundation).
//
// Seeds idempotent demo content into D1 and uploads generated test MP3s (a
// 12-minute file for the original fixtures, a 30-second file for the bedtime
// autoplay fixture) into both R2 buckets, either against wrangler's local
// emulation or against the staging environment (remote). Run with tsx:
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
import { r2KeySchema, voiceSampleKeySchema } from "../src/lib/audio/r2-key";
import { placement } from "../src/lib/pipeline/placement";
import { newUlid } from "../src/lib/ulid";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const REPO_ROOT = join(import.meta.dirname, "..");
const WRANGLER_BIN = join(REPO_ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const TEMP_BASE = "/tmp/opencode"; // temp artifacts live here, never inside the repo

const MP3_TARGET_SECONDS = 720; // 12 minutes
const MP3_SAMPLE_RATE = 44100;
const MP3_BIT_RATE = 96_000;

// The bedtime fixture's SHORT audio (add-audio-player task 3.2): its 30 s
// duration lets e2e reach a real natural end without waiting minutes.
const BEDTIME_MP3_TARGET_SECONDS = 30;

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
// Fixed seed ids — frozen ULIDs; re-runs delete and re-insert exactly these rows.
// Convention: <role>-<what>[-<n>]; see SEED_IDS comments.
// ---------------------------------------------------------------------------

const SEED_IDS = {
	storyTale: "01M8C3360QWSZAFANXP5PPA1TN",
	storyBook: "01M8C3360VEQ3EVY178GFDE851",
	storyDraft: "01M8C3360V5TD92WFCY3288F1Y",
	// add-story-pages (task 2.4): a beta English story version so the beta
	// label/noindex page path is e2e-verifiable. Master row published, the
	// en version beta — visible with the label, out of every listing.
	storyBeta: "01M8EDCC5CJW5FW3K14M4JHXM4",
	// add-audio-player (task 3.2): a book with TWO FREE chapters — the
	// autoplay happy-path fixture (episode 1 ends → episode 2 starts).
	// Its audio is a short 30 s file so e2e can reach a natural end fast;
	// every existing row and R2 key stays untouched (the C06 rule).
	storyBedtime: "01M8EGK64FKZVSVDYHTJ9VJTJC",
	chapterBedtime1: "01M8EGK6HDNDWSS2GESG1YT29Z",
	chapterBedtime2: "01M8EGK6Y1BD23003MA34N0E73",
	chapterI18nBedtime1En: "01M8EGK7ASRYB2SPJ771NY01K5",
	chapterI18nBedtime2En: "01M8EGK7QH3CN6KWBST54KTR8F",
	audioBedtime1V1: "01M8EGK84S3NP6PY5YYVS6JSCW",
	audioBedtime2V1: "01M8EGK8HE7750Z3QPPHDPW8DW",
	chapterTale1: "01M8C3360VVHEV5H63T0ZW0CKS",
	chapterBook1: "01M8C3360VZHXPXRRJ9ER3ZA83",
	chapterBook2: "01M8C3360VW8QKDQS09DW0XP9M",
	chapterBook3: "01M8C3360V006YHB8YEAPDBMZN",
	chapterBeta1: "01M8EDCC5CK3YQP3MV1EJ8FD7R",
	chapterI18nTale1En: "01M8C3360VNTYZMJPQSMEDK0JX",
	chapterI18nBook1En: "01M8C3360WV946454PGMMAN7E0",
	chapterI18nBook2En: "01M8C3360WXGMCD027CB13RGFN",
	chapterI18nBook3En: "01M8C3360W092TSK8ER1W6F56E",
	chapterI18nBeta1En: "01M8EDCC5CKB901R33FHZ8BXC1",
	audioTale1V1: "01M8C3360WNC8FQBJDHBXBTF5H",
	audioBook1V1: "01M8C3360WSYNBVZ6KXTSZ08NG",
	audioBook2V1: "01M8C3360W9FRQDWJH96BR5F7S",
	audioBook3V1: "01M8C3360WQQBYE07ESTKHH522",
	// add-content-model (task 4.1): collections, per-language collection rows
	// and seed voices for the per-story cast.
	collectionGrimm: "01M7Q5CQG09ZDBNEWA3THNE6C2",
	collectionOz: "01M7Q5CQG174K87CWS3TKZYR0R",
	// add-seo-base (task 1.1/2.3): a second collection holding the pigs tale
	// AND the sleepy train, so a story page has a same-collection neighbour —
	// the related-stories block has a fixture and the bedtime hub is servable.
	collectionBedtime: "01M8EMMXK23AXMB75NSBK7J6RH",
	voiceNarrator: "01M7Q5CQG2MVBQEV7ERJS35T4Y",
	voicePig: "01M7Q5CQG37GZV105G2GHDQ5SC",
	voiceWolf: "01M7Q5CQG43FZC44DF3HK48KH3",
	voiceDorothy: "01M7Q5CQG5RTZ34GE1XPKB6GTE",
	voiceScarecrow: "01M7Q5CQG6WD4WR3VKMFQPQK3W",
	// add-voice-sample (e2e fixture): ONE live en sample, cut in name from the
	// pigs tale's seeded free-chapter narration, so /en renders the home
	// control and e2e/voice-sample.spec.ts can play it. Its object exists only
	// through the e2e route interception (the real bytes are the pipeline's
	// cut/approve work, tasks 2.1–2.3).
	voiceSampleEn: "01M93BT13SN23HPTD8AZZ4F1P8",
} as const;

const SEED_STORY_IDS = [
	SEED_IDS.storyTale,
	SEED_IDS.storyBook,
	SEED_IDS.storyDraft,
	SEED_IDS.storyBeta,
	SEED_IDS.storyBedtime,
];
const SEED_CHAPTER_IDS = [
	SEED_IDS.chapterTale1,
	SEED_IDS.chapterBook1,
	SEED_IDS.chapterBook2,
	SEED_IDS.chapterBook3,
	SEED_IDS.chapterBeta1,
	SEED_IDS.chapterBedtime1,
	SEED_IDS.chapterBedtime2,
];
const SEED_CHAPTER_I18N_IDS = [
	SEED_IDS.chapterI18nTale1En,
	SEED_IDS.chapterI18nBook1En,
	SEED_IDS.chapterI18nBook2En,
	SEED_IDS.chapterI18nBook3En,
	SEED_IDS.chapterI18nBeta1En,
	SEED_IDS.chapterI18nBedtime1En,
	SEED_IDS.chapterI18nBedtime2En,
];
const SEED_AUDIO_IDS = [
	SEED_IDS.audioTale1V1,
	SEED_IDS.audioBook1V1,
	SEED_IDS.audioBook2V1,
	SEED_IDS.audioBook3V1,
	SEED_IDS.audioBedtime1V1,
	SEED_IDS.audioBedtime2V1,
];
const SEED_COLLECTION_IDS = [
	SEED_IDS.collectionGrimm,
	SEED_IDS.collectionOz,
	SEED_IDS.collectionBedtime,
];
const SEED_VOICE_IDS = [
	SEED_IDS.voiceNarrator,
	SEED_IDS.voicePig,
	SEED_IDS.voiceWolf,
	SEED_IDS.voiceDorothy,
	SEED_IDS.voiceScarecrow,
];
const SEED_VOICE_SAMPLE_IDS = [SEED_IDS.voiceSampleEn];

// All seed timestamps share this instant so runs stay deterministic.
const SEED_TIMESTAMP_MS = Date.parse("2026-11-26T00:00:00Z");

// The restriction demo row (task 4.1): the draft story restricted in de until
// 2027, so the market-restriction filter has a fixture. Its own fixed instant.
const SEED_RESTRICTION_UNTIL_MS = Date.parse("2027-01-01T00:00:00Z");

// ---------------------------------------------------------------------------
// Seed content
// ---------------------------------------------------------------------------

type AudioRow = {
	readonly id: string;
	readonly chapterI18nId: string;
	readonly r2Key: string;
	/** Which generated MP3 this row plays ("bedtime" = the 30 s fixture). */
	readonly file: "main" | "bedtime";
	/** The chapter's 1-based number within its story (placement() needs it). */
	readonly chapterNumber: number;
	/** The story's free_chapters (seed: tale 1, Oz book 1, bedtime book 2). */
	readonly freeChapters: number;
};

/**
 * The audio fixtures. The paid rows (Oz chapters 2–3: the book's
 * free_chapters is 1) carry NO public object — audio-delivery "Private
 * storage" (add-pipeline-cli task 1.3 corrected the old both-buckets habit);
 * the upload loop decides via the shared placement() rule.
 */
const AUDIO_ROWS: readonly AudioRow[] = [
	{
		id: SEED_IDS.audioTale1V1,
		chapterI18nId: SEED_IDS.chapterI18nTale1En,
		r2Key: "en/seed-the-three-little-pigs/ch1-v1.mp3",
		file: "main",
		chapterNumber: 1,
		freeChapters: 1,
	},
	{
		id: SEED_IDS.audioBook1V1,
		chapterI18nId: SEED_IDS.chapterI18nBook1En,
		r2Key: "en/seed-the-wonderful-wizard-of-oz/ch1-v1.mp3",
		file: "main",
		chapterNumber: 1,
		freeChapters: 1,
	},
	{
		id: SEED_IDS.audioBook2V1,
		chapterI18nId: SEED_IDS.chapterI18nBook2En,
		r2Key: "en/seed-the-wonderful-wizard-of-oz/ch2-v1.mp3",
		file: "main",
		chapterNumber: 2,
		freeChapters: 1,
	},
	{
		id: SEED_IDS.audioBook3V1,
		chapterI18nId: SEED_IDS.chapterI18nBook3En,
		r2Key: "en/seed-the-wonderful-wizard-of-oz/ch3-v1.mp3",
		file: "main",
		chapterNumber: 3,
		freeChapters: 1,
	},
	// add-audio-player (task 3.2): the two FREE chapters of the bedtime book.
	{
		id: SEED_IDS.audioBedtime1V1,
		chapterI18nId: SEED_IDS.chapterI18nBedtime1En,
		r2Key: "en/seed-the-sleepy-train/ch1-v1.mp3",
		file: "bedtime",
		chapterNumber: 1,
		freeChapters: 2,
	},
	{
		id: SEED_IDS.audioBedtime2V1,
		chapterI18nId: SEED_IDS.chapterI18nBedtime2En,
		r2Key: "en/seed-the-sleepy-train/ch2-v1.mp3",
		file: "bedtime",
		chapterNumber: 2,
		freeChapters: 2,
	},
];

const TALE_SLUG = "seed-the-three-little-pigs";
const BOOK_SLUG = "seed-the-wonderful-wizard-of-oz";
const DRAFT_SLUG = "seed-draft-story";
const BETA_SLUG = "seed-beta-tale";
const BEDTIME_SLUG = "seed-the-sleepy-train";

/**
 * add-voice-sample (e2e fixture): the one live en voice sample — a 30 s
 * excerpt window inside the pigs tale's seeded narration, status "live" with
 * a recorded seed approval, so the home control renders. The key carries the
 * id UPPERCASE (voiceSampleKeySchema: the file segment is the raw 26-char
 * ULID), and the metadata values are plausible excerpt numbers, not
 * measurements — the real cut/loudness work is the pipeline's (tasks 2.1–2.3).
 */
const VOICE_SAMPLE_ROWS: ReadonlyArray<{
	readonly id: string;
	readonly lang: string;
	readonly sourceAudioAssetId: string;
	readonly startMs: number;
	readonly endMs: number;
	readonly r2Key: string;
	readonly bytes: number;
	readonly durationS: number;
	readonly lufs: number;
}> = [
	{
		id: SEED_IDS.voiceSampleEn,
		lang: "en",
		sourceAudioAssetId: SEED_IDS.audioTale1V1,
		startMs: 5000,
		endMs: 35000,
		r2Key: `samples/en/${SEED_IDS.voiceSampleEn}.mp3`,
		bytes: 24_000,
		durationS: 30,
		lufs: -16.2,
	},
];

// ---------------------------------------------------------------------------
// Collections, cast and voices (task 4.1)
// ---------------------------------------------------------------------------

/** Per-language display rows; slugs live in the script's "seed-" namespace. */
const COLLECTION_I18N_ROWS: ReadonlyArray<{
	readonly collectionId: string;
	readonly lang: string;
	readonly slug: string;
	readonly name: string;
}> = [
	{
		collectionId: SEED_IDS.collectionGrimm,
		lang: "en",
		slug: "seed-brothers-grimm",
		name: "Brothers Grimm",
	},
	{
		collectionId: SEED_IDS.collectionGrimm,
		lang: "de",
		slug: "seed-brueder-grimm",
		name: "Brüder Grimm",
	},
	{ collectionId: SEED_IDS.collectionOz, lang: "en", slug: "seed-oz-series", name: "Oz Series" },
	{ collectionId: SEED_IDS.collectionOz, lang: "de", slug: "seed-oz-serie", name: "Oz-Serie" },
	{
		collectionId: SEED_IDS.collectionBedtime,
		lang: "en",
		slug: "seed-bedtime-favourites",
		name: "Bedtime favourites",
	},
	{
		collectionId: SEED_IDS.collectionBedtime,
		lang: "de",
		slug: "seed-bettgeschichten",
		name: "Bettgeschichten",
	},
];

const STORY_COLLECTION_ROWS: ReadonlyArray<{
	readonly storyId: string;
	readonly collectionId: string;
}> = [
	{ storyId: SEED_IDS.storyTale, collectionId: SEED_IDS.collectionGrimm },
	{ storyId: SEED_IDS.storyBook, collectionId: SEED_IDS.collectionOz },
	// add-seo-base: the pigs tale and the sleepy train share the bedtime
	// collection — each story's page then has a published same-collection
	// neighbour for the related-stories block (task 2.3).
	{ storyId: SEED_IDS.storyTale, collectionId: SEED_IDS.collectionBedtime },
	{ storyId: SEED_IDS.storyBedtime, collectionId: SEED_IDS.collectionBedtime },
];

const VOICE_ROWS: ReadonlyArray<{
	readonly id: string;
	readonly providerVoiceId: string;
	readonly displayName: string;
	readonly settings: string;
}> = [
	{
		id: SEED_IDS.voiceNarrator,
		providerVoiceId: "seed-narrator",
		displayName: "Seed Narrator",
		settings: '{"stability":0.75,"similarity_boost":0.8}',
	},
	{
		id: SEED_IDS.voicePig,
		providerVoiceId: "seed-pig",
		displayName: "Seed First Pig",
		settings: '{"stability":0.6,"similarity_boost":0.7}',
	},
	{
		id: SEED_IDS.voiceWolf,
		providerVoiceId: "seed-wolf",
		displayName: "Seed Wolf",
		settings: '{"stability":0.5,"similarity_boost":0.9}',
	},
	{
		id: SEED_IDS.voiceDorothy,
		providerVoiceId: "seed-dorothy",
		displayName: "Seed Dorothy",
		settings: '{"stability":0.7,"similarity_boost":0.75}',
	},
	{
		id: SEED_IDS.voiceScarecrow,
		providerVoiceId: "seed-scarecrow",
		displayName: "Seed Scarecrow",
		settings: '{"stability":0.55,"similarity_boost":0.8}',
	},
];

/** The cast per story and language (audio-narration); voices are shared resources. */
const STORY_CAST_ROWS: ReadonlyArray<{
	readonly storyId: string;
	readonly lang: string;
	readonly character: string;
	readonly voiceId: string;
}> = [
	{
		storyId: SEED_IDS.storyTale,
		lang: "en",
		character: "Narrator",
		voiceId: SEED_IDS.voiceNarrator,
	},
	{ storyId: SEED_IDS.storyTale, lang: "en", character: "First Pig", voiceId: SEED_IDS.voicePig },
	{ storyId: SEED_IDS.storyTale, lang: "en", character: "Wolf", voiceId: SEED_IDS.voiceWolf },
	{
		storyId: SEED_IDS.storyBook,
		lang: "en",
		character: "Narrator",
		voiceId: SEED_IDS.voiceNarrator,
	},
	{ storyId: SEED_IDS.storyBook, lang: "en", character: "Dorothy", voiceId: SEED_IDS.voiceDorothy },
	{
		storyId: SEED_IDS.storyBook,
		lang: "en",
		character: "Scarecrow",
		voiceId: SEED_IDS.voiceScarecrow,
	},
];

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

// The bedtime book (add-audio-player task 3.2): two SHORT chapters, both
// free, so autoplay's happy path (1 ends → 2 starts) is e2e-reachable.
const BEDTIME_CHAPTER_TEXTS: readonly string[] = [
	"The sleepy train pulls out of the station at dusk, one soft car for every dreamer aboard. The wheels sing a low, warm song — here comes the bridge, here comes the hill — and every little light in every little car dims, one by one, as the stars come out.",
	"At bedtime lane the train slows to a whisper and the doors open onto a street of quiet houses. One by one the dreamers step down, each carrying a small warm lamp, and the sleepy train rolls on alone into the night, saving the last whistle for tomorrow.",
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

async function generateTestMp3(targetPath: string, targetSeconds: number): Promise<void> {
	await run(
		"ffmpeg",
		[
			"-y",
			"-f",
			"lavfi",
			"-i",
			`anullsrc=r=${MP3_SAMPLE_RATE}:cl=mono`,
			"-t",
			String(targetSeconds),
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
		`generate ${targetSeconds}-second test MP3`,
	);
}

async function probeMp3(path: string, targetSeconds: number): Promise<Mp3Probe> {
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
	if (Math.abs(probe.durationS - targetSeconds) > 2) {
		throw new Error(`unexpected duration ${probe.durationS}s (wanted ~${targetSeconds}s)`);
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

type Mp3Files = {
	/** The 12-minute file's bytes and measured duration. */
	main: { bytes: number; durationS: number };
	/** The 30-second bedtime fixture's bytes and measured duration. */
	bedtime: { bytes: number; durationS: number };
};

function buildSeedSql(files: Mp3Files, mode: Mode): string {
	// The seed is the only r2_key writer today — every key it writes is
	// validated through the shared schema (add-content-model design decision
	// 7; add-voice-sample adds the samples/ prefix schema). Throws with the
	// schema's message on the first invalid key.
	for (const row of AUDIO_ROWS) {
		r2KeySchema.parse(row.r2Key);
	}
	for (const row of VOICE_SAMPLE_ROWS) {
		voiceSampleKeySchema.parse(row.r2Key);
	}

	const ts = String(SEED_TIMESTAMP_MS);
	const pdNotes = "Seed data for the Stage 0 technical spike; not a real catalog entry.";

	// stories: free_chapters is omitted so the DEFAULT (1) applies — the tale is fully free
	// by the type rule and book chapters 2-3 are paid, which is what the spike tests need.
	// add-seo-base (task 1.1): original_author backfilled from the PD catalog —
	// Oz's author is L. Frank Baum; the pigs tale is anonymous folk (null:
	// JSON-LD omits the author rather than inventing one), the draft and beta
	// fixtures stay null.
	const storyValues = [
		`(${sqlString(SEED_IDS.storyTale)}, 'tale', 'en', ${sqlString("seed")}, ${sqlString("seed:placeholder")}, ${sqlString(pdNotes)}, ${sqlNullableString(null)}, ${sqlNullableInt(3)}, ${sqlNullableInt(7)}, 'published', ${ts}, ${ts})`,
		`(${sqlString(SEED_IDS.storyBook)}, 'book', 'en', ${sqlString("seed")}, ${sqlString("seed:placeholder")}, ${sqlString(pdNotes)}, ${sqlString("L. Frank Baum")}, ${sqlNullableInt(4)}, ${sqlNullableInt(9)}, 'published', ${ts}, ${ts})`,
		`(${sqlString(SEED_IDS.storyDraft)}, 'tale', 'en', ${sqlString("seed")}, ${sqlString("seed:placeholder")}, ${sqlString(pdNotes)}, ${sqlNullableString(null)}, ${sqlNullableInt(3)}, ${sqlNullableInt(7)}, 'draft', ${ts}, ${ts})`,
		// add-story-pages (task 2.4): the master row is published — only the en
		// language version sits in beta (visible with label + noindex, never in
		// listings, unreachable as draft).
		`(${sqlString(SEED_IDS.storyBeta)}, 'tale', 'en', ${sqlString("seed")}, ${sqlString("seed:placeholder")}, ${sqlString(pdNotes)}, ${sqlNullableString(null)}, ${sqlNullableInt(3)}, ${sqlNullableInt(7)}, 'published', ${ts}, ${ts})`,
	].join(",\n\t");

	// add-audio-player (task 3.2): the bedtime book sets free_chapters = 2
	// EXPLICITLY (both its chapters free) — the autoplay happy-path fixture.
	// A separate INSERT with its own column list keeps the four rows above
	// identical to what earlier seeds wrote apart from the added column (the
	// C06 rule); add-seo-base adds original_author (the sleepy train is an
	// original work — no author).
	const bedtimeStoryValues = `(${sqlString(SEED_IDS.storyBedtime)}, 'book', 'en', ${sqlString("seed")}, ${sqlString("seed:placeholder")}, ${sqlString(pdNotes)}, ${sqlNullableString(null)}, ${sqlNullableInt(3)}, ${sqlNullableInt(7)}, 'published', ${ts}, ${ts}, 2)`;

	// story_i18n gains seo_title/seo_desc in migration 0002; the published
	// rows carry them (nullable until the SEO change consumes them), the
	// draft row stays null. Migration 0004 (add-pipeline-cli) adds
	// edited_by — the about-block editor: the published fixtures carry
	// "seed" (the disclosure renders it), draft/beta stay null (pre-editorial).
	const storyI18nValues = [
		`(${sqlString(SEED_IDS.storyTale)}, 'en', ${sqlString(TALE_SLUG)}, 'The Three Little Pigs', ${sqlString("Three pigs, three houses, and one very out-of-breath wolf: a retelling for bedtime.")}, ${sqlString("A seed retelling of the English fairy tale, written for the Stage 0 spike so the stream, cache and page work has real content to serve.")}, ${sqlString("The Three Little Pigs — a bedtime retelling")}, ${sqlString("Three pigs, three houses and one out-of-breath wolf, retold for bedtime with free AI narration.")}, 'published', ${sqlString("seed")}, ${ts}, ${sqlString("seed")})`,
		`(${sqlString(SEED_IDS.storyBook)}, 'en', ${sqlString(BOOK_SLUG)}, 'The Wonderful Wizard of Oz', ${sqlString("A cyclone carries Dorothy and Toto to Oz; the first three chapters of the seed book.")}, ${sqlString("Seed chapters one to three, retold for the Stage 0 spike. Chapter 1 is free; chapters 2 and 3 stand in for paid audio.")}, ${sqlString("The Wonderful Wizard of Oz — free first chapters")}, ${sqlString("Read and hear the first chapters of Oz for free; the full book comes with the subscription.")}, 'published', ${sqlString("seed")}, ${ts}, ${sqlString("seed")})`,
		`(${sqlString(SEED_IDS.storyDraft)}, 'en', ${sqlString(DRAFT_SLUG)}, 'Seed Draft Story', ${sqlString("Draft summary; filled in before review.")}, ${sqlString("Draft about-this-tale text; filled in before review.")}, ${sqlNullableString(null)}, ${sqlNullableString(null)}, 'draft', ${sqlNullableString(null)}, ${sqlNullableInt(null)}, ${sqlNullableString(null)})`,
		`(${sqlString(SEED_IDS.storyBeta)}, 'en', ${sqlString(BETA_SLUG)}, 'The Seed Beta Tale', ${sqlString("A beta language version: readable before its full editorial review, out of every listing, and not shown to search engines.")}, ${sqlString("Seeded by add-story-pages (task 2.4) so the beta label and the per-page noindex directive are verifiable end to end. No audio is attached on purpose: the page must render its no-audio note.")}, ${sqlNullableString(null)}, ${sqlNullableString(null)}, 'beta', ${sqlNullableString(null)}, ${sqlNullableInt(null)}, ${sqlNullableString(null)})`,
		// add-audio-player (task 3.2): the autoplay fixture's language version.
		`(${sqlString(SEED_IDS.storyBedtime)}, 'en', ${sqlString(BEDTIME_SLUG)}, 'The Sleepy Train', ${sqlString("A gentle train ride to Bedtime Lane: two short, sleepy chapters, both free.")}, ${sqlString("Seeded by add-audio-player (task 3.2) as the autoplay fixture: a book with two free chapters and short audio, so a natural end — and the automatic start of the next episode — is reachable in tests. Its pages behave like any published book's.")}, ${sqlString("The Sleepy Train — two free bedtime chapters")}, ${sqlString("Ride to Bedtime Lane in two short chapters; both play free, one flowing into the next.")}, 'published', ${sqlString("seed")}, ${ts}, ${sqlString("seed")})`,
	].join(",\n\t");

	const chapterValues = [
		`(${sqlString(SEED_IDS.chapterTale1)}, ${sqlString(SEED_IDS.storyTale)}, 1)`,
		`(${sqlString(SEED_IDS.chapterBook1)}, ${sqlString(SEED_IDS.storyBook)}, 1)`,
		`(${sqlString(SEED_IDS.chapterBook2)}, ${sqlString(SEED_IDS.storyBook)}, 2)`,
		`(${sqlString(SEED_IDS.chapterBook3)}, ${sqlString(SEED_IDS.storyBook)}, 3)`,
		`(${sqlString(SEED_IDS.chapterBeta1)}, ${sqlString(SEED_IDS.storyBeta)}, 1)`,
		`(${sqlString(SEED_IDS.chapterBedtime1)}, ${sqlString(SEED_IDS.storyBedtime)}, 1)`,
		`(${sqlString(SEED_IDS.chapterBedtime2)}, ${sqlString(SEED_IDS.storyBedtime)}, 2)`,
	].join(",\n\t");

	const chapterTitles = [
		"Chapter 1: The House of Straw",
		"Chapter 1: The Cyclone",
		"Chapter 2: The Council with the Munchkins",
		"Chapter 3: How Dorothy Saved the Scarecrow",
		"Chapter 1: The Beta Preview",
		"Chapter 1: Pulling Out at Dusk",
		"Chapter 2: Bedtime Lane",
	];
	// chapter_i18n gains script_json/est_minutes/text_version/similarity_flag/
	// similarity_note in migration 0002: the seed pins text_version 1 and
	// similarity_flag 0 explicitly, carries est_minutes (the tale sits in the
	// "short" catalog bucket, the book totals 21 minutes — "long"), and
	// leaves script_json and the similarity note to the pipeline.
	const chapterI18nValues = [
		`(${sqlString(SEED_IDS.chapterI18nTale1En)}, ${sqlString(SEED_IDS.chapterTale1)}, 'en', ${sqlString(chapterTitles[0])}, ${sqlString(TALE_TEXT)}, ${sqlNullableString(null)}, 4, 1, 0, ${sqlNullableString(null)}, 'published')`,
		`(${sqlString(SEED_IDS.chapterI18nBook1En)}, ${sqlString(SEED_IDS.chapterBook1)}, 'en', ${sqlString(chapterTitles[1])}, ${sqlString(BOOK_CHAPTER_TEXTS[0])}, ${sqlNullableString(null)}, 6, 1, 0, ${sqlNullableString(null)}, 'published')`,
		`(${sqlString(SEED_IDS.chapterI18nBook2En)}, ${sqlString(SEED_IDS.chapterBook2)}, 'en', ${sqlString(chapterTitles[2])}, ${sqlString(BOOK_CHAPTER_TEXTS[1])}, ${sqlNullableString(null)}, 7, 1, 0, ${sqlNullableString(null)}, 'published')`,
		`(${sqlString(SEED_IDS.chapterI18nBook3En)}, ${sqlString(SEED_IDS.chapterBook3)}, 'en', ${sqlString(chapterTitles[3])}, ${sqlString(BOOK_CHAPTER_TEXTS[2])}, ${sqlNullableString(null)}, 8, 1, 0, ${sqlNullableString(null)}, 'published')`,
		`(${sqlString(SEED_IDS.chapterI18nBeta1En)}, ${sqlString(SEED_IDS.chapterBeta1)}, 'en', ${sqlString(chapterTitles[4])}, ${sqlString("A beta version of a bedtime tale. The text below the summary is free to read while the version awaits its native review; the page carries the beta label and instructs search engines not to index it.")}, ${sqlNullableString(null)}, 5, 1, 0, ${sqlNullableString(null)}, 'published')`,
		// add-audio-player (task 3.2): the bedtime chapters, est 1 min each.
		`(${sqlString(SEED_IDS.chapterI18nBedtime1En)}, ${sqlString(SEED_IDS.chapterBedtime1)}, 'en', ${sqlString(chapterTitles[5])}, ${sqlString(BEDTIME_CHAPTER_TEXTS[0])}, ${sqlNullableString(null)}, 1, 1, 0, ${sqlNullableString(null)}, 'published')`,
		`(${sqlString(SEED_IDS.chapterI18nBedtime2En)}, ${sqlString(SEED_IDS.chapterBedtime2)}, 'en', ${sqlString(chapterTitles[6])}, ${sqlString(BEDTIME_CHAPTER_TEXTS[1])}, ${sqlNullableString(null)}, 1, 1, 0, ${sqlNullableString(null)}, 'published')`,
	].join(",\n\t");

	const audioValues = AUDIO_ROWS.map((row) => {
		const file = row.file === "bedtime" ? files.bedtime : files.main;
		return `(${sqlString(row.id)}, ${sqlString(row.chapterI18nId)}, 1, 'ready', ${sqlString(row.r2Key)}, ${file.bytes}, ${file.durationS}, 'audio/mpeg')`;
	}).join(",\n\t");

	// add-voice-sample: the one live en sample (its parent audio row above).
	const voiceSampleValues = VOICE_SAMPLE_ROWS.map(
		(row) =>
			`(${sqlString(row.id)}, ${sqlString(row.lang)}, ${sqlString(row.sourceAudioAssetId)}, ${row.startMs}, ${row.endMs}, ${sqlString(row.r2Key)}, ${row.bytes}, ${row.durationS}, ${row.lufs}, 'live', ${sqlString("seed")}, ${ts}, ${ts})`,
	).join(",\n\t");

	const collectionValues = SEED_COLLECTION_IDS.map((id) => `(${sqlString(id)}, ${ts})`).join(
		",\n\t",
	);

	const collectionI18nValues = COLLECTION_I18N_ROWS.map(
		(row) =>
			`(${sqlString(row.collectionId)}, ${sqlString(row.lang)}, ${sqlString(row.slug)}, ${sqlString(row.name)})`,
	).join(",\n\t");

	const storyCollectionValues = STORY_COLLECTION_ROWS.map(
		(row) => `(${sqlString(row.storyId)}, ${sqlString(row.collectionId)})`,
	).join(",\n\t");

	const voiceValues = VOICE_ROWS.map(
		(row) =>
			`(${sqlString(row.id)}, 'seed', ${sqlString(row.providerVoiceId)}, 'en', ${sqlString(row.displayName)}, ${sqlString(row.settings)})`,
	).join(",\n\t");

	const castValues = STORY_CAST_ROWS.map(
		(row) =>
			`(${sqlString(row.storyId)}, ${sqlString(row.lang)}, ${sqlString(row.character)}, ${sqlString(row.voiceId)})`,
	).join(",\n\t");

	const restrictionValues = `(${sqlString(SEED_IDS.storyDraft)}, 'de', ${String(SEED_RESTRICTION_UNTIL_MS)})`;

	return [
		"-- cleanup, child tables first (re-runs converge to the same state)",
		// voice_samples references audio_assets: its DELETE is first (child-first).
		`DELETE FROM voice_samples WHERE id IN (${sqlIdList(SEED_VOICE_SAMPLE_IDS)});`,
		`DELETE FROM audio_assets WHERE id IN (${sqlIdList(SEED_AUDIO_IDS)});`,
		`DELETE FROM chapter_i18n WHERE id IN (${sqlIdList(SEED_CHAPTER_I18N_IDS)});`,
		`DELETE FROM chapters WHERE id IN (${sqlIdList(SEED_CHAPTER_IDS)});`,
		`DELETE FROM story_cast WHERE story_id IN (${sqlIdList(SEED_STORY_IDS)});`,
		`DELETE FROM story_restrictions WHERE story_id IN (${sqlIdList(SEED_STORY_IDS)});`,
		`DELETE FROM story_collections WHERE story_id IN (${sqlIdList(SEED_STORY_IDS)}) OR collection_id IN (${sqlIdList(SEED_COLLECTION_IDS)});`,
		// "seed-" is this script's slug namespace; catches stale i18n rows from older runs.
		`DELETE FROM story_i18n WHERE slug LIKE 'seed-%';`,
		`DELETE FROM stories WHERE id IN (${sqlIdList(SEED_STORY_IDS)});`,
		`DELETE FROM collection_i18n WHERE collection_id IN (${sqlIdList(SEED_COLLECTION_IDS)});`,
		`DELETE FROM collections WHERE id IN (${sqlIdList(SEED_COLLECTION_IDS)});`,
		`DELETE FROM voices WHERE id IN (${sqlIdList(SEED_VOICE_IDS)});`,
		"",
		"-- seed rows, parent tables first",
		`INSERT INTO stories (id, type, origin_lang, source_collection, pd_source_ref, pd_notes, original_author, age_min, age_max, status, created_at, updated_at) VALUES\n\t${storyValues};`,
		`INSERT INTO stories (id, type, origin_lang, source_collection, pd_source_ref, pd_notes, original_author, age_min, age_max, status, created_at, updated_at, free_chapters) VALUES\n\t${bedtimeStoryValues};`,
		`INSERT INTO story_i18n (story_id, lang, slug, title, summary, about_md, seo_title, seo_desc, status, reviewed_by, reviewed_at, edited_by) VALUES\n\t${storyI18nValues};`,
		`INSERT INTO chapters (id, story_id, number) VALUES\n\t${chapterValues};`,
		`INSERT INTO chapter_i18n (id, chapter_id, lang, title, text_md, script_json, est_minutes, text_version, similarity_flag, similarity_note, status) VALUES\n\t${chapterI18nValues};`,
		`INSERT INTO audio_assets (id, chapter_i18n_id, version, status, r2_key, bytes, duration_s, content_type) VALUES\n\t${audioValues};`,
		`INSERT INTO voice_samples (id, lang, source_audio_asset_id, start_ms, end_ms, r2_key, bytes, duration_s, lufs, status, approved_by, approved_at, created_at) VALUES\n\t${voiceSampleValues};`,
		`INSERT INTO collections (id, created_at) VALUES\n\t${collectionValues};`,
		`INSERT INTO collection_i18n (collection_id, lang, slug, name) VALUES\n\t${collectionI18nValues};`,
		`INSERT INTO story_collections (story_id, collection_id) VALUES\n\t${storyCollectionValues};`,
		`INSERT INTO voices (id, provider, provider_voice_id, lang, display_name, settings_json) VALUES\n\t${voiceValues};`,
		`INSERT INTO story_cast (story_id, lang, character, voice_id) VALUES\n\t${castValues};`,
		`INSERT INTO story_restrictions (story_id, lang, restricted_until) VALUES\n\t${restrictionValues};`,
		"",
		...coverFixtureSql(mode),
	].join("\n");
}

/**
 * LOCAL-ONLY cover fixtures (add-story-covers task 5.6): a published cover on
 * the pigs tale, a book cover on Oz and an own cover on Oz episode 1 (episode
 * 2 therefore falls back to the book cover; the sleepy train has none). The
 * files are not uploaded — e2e asserts markup and URLs, never the pixels.
 * STAGING gets NO cover_version on purpose: a version without a file would
 * render a broken image, so staging covers come from the real pipeline.
 */
function coverFixtureSql(mode: Mode): string[] {
	if (mode !== "local") {
		return [];
	}
	const at = SEED_TIMESTAMP_MS;
	return [
		"-- local-only cover fixtures (never seeded on staging)",
		`UPDATE story_i18n SET cover_version = 1, cover_alt = 'Three little pigs in front of their brick house', cover_approved_by = 'Seed Approver', cover_approved_at = ${at} WHERE story_id = ${sqlString(SEED_IDS.storyTale)} AND lang = 'en';`,
		`UPDATE story_i18n SET cover_version = 2, cover_alt = 'Dorothy and Toto on the yellow brick road', cover_approved_by = 'Seed Approver', cover_approved_at = ${at} WHERE story_id = ${sqlString(SEED_IDS.storyBook)} AND lang = 'en';`,
		`UPDATE chapter_i18n SET cover_version = 4, cover_alt = 'A cyclone lifting Dorothy''s house into the sky', cover_approved_by = 'Seed Approver', cover_approved_at = ${at} WHERE id = ${sqlString(SEED_IDS.chapterI18nBook1En)};`,
		"",
	];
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
	console.log(`fresh story id:\t${newUlid()}`);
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
		await generateTestMp3(mp3Path, MP3_TARGET_SECONDS);
		const probe = await probeMp3(mp3Path, MP3_TARGET_SECONDS);
		console.log(
			`seed: measured MP3 — ${probe.durationS}s, ${probe.bytes} bytes, ${probe.channels}ch, ` +
				`${probe.sampleRate} Hz, ~${probe.bitRate} bps`,
		);

		const bedtimePath = join(tempDir, "seed-audio-bedtime.mp3");
		await generateTestMp3(bedtimePath, BEDTIME_MP3_TARGET_SECONDS);
		const bedtimeProbe = await probeMp3(bedtimePath, BEDTIME_MP3_TARGET_SECONDS);
		console.log(
			`seed: measured bedtime MP3 — ${bedtimeProbe.durationS}s, ${bedtimeProbe.bytes} bytes`,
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
		await writeFile(
			sqlPath,
			buildSeedSql(
				{
					main: { bytes: probe.bytes, durationS: probe.durationS },
					bedtime: { bytes: bedtimeProbe.bytes, durationS: bedtimeProbe.durationS },
				},
				options.mode,
			),
			"utf8",
		);
		await runWrangler(
			["d1", "execute", target.d1Database, `--file=${sqlPath}`, ...target.d1Flags],
			"apply seed SQL to D1",
		);

		// Placement follows audio-delivery "Private storage" via the shared
		// placement() rule (add-pipeline-cli task 1.3): free chapters keep the
		// public object the 302 redirect points at; PAID rows upload to the
		// PRIVATE bucket only — the old both-buckets habit was a fixture-only
		// deviation from the spec. The bedtime rows upload their own short file.
		for (const row of AUDIO_ROWS) {
			const filePath = row.file === "bedtime" ? bedtimePath : mp3Path;
			if (placement(row.freeChapters, row.chapterNumber) === "public+private") {
				await uploadToR2(target, target.publicBucket, row.r2Key, filePath);
			}
			await uploadToR2(target, target.privateBucket, row.r2Key, filePath);
		}

		const publicUploads = AUDIO_ROWS.filter(
			(row) => placement(row.freeChapters, row.chapterNumber) === "public+private",
		).length;
		console.log(
			`seed: done — ${SEED_STORY_IDS.length} stories (1 beta version, 1 two-free-chapter book, 1 authored original), ` +
				`${SEED_CHAPTER_IDS.length} chapters, ` +
				`${SEED_CHAPTER_I18N_IDS.length} chapter_i18n, ${AUDIO_ROWS.length} audio_assets, ` +
				`${SEED_COLLECTION_IDS.length} collections (${COLLECTION_I18N_ROWS.length} i18n rows), ` +
				`${VOICE_ROWS.length} voices, ${STORY_CAST_ROWS.length} cast rows, 1 restriction demo, ` +
				`${VOICE_SAMPLE_ROWS.length} voice sample, ` +
				`${publicUploads} public + ${AUDIO_ROWS.length} private R2 uploads`,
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
