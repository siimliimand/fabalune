import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ObjectStore, PipelineIo } from "../../pipeline/context";
import { buildLoop, prepareMusic, readMusicConfig } from "../../pipeline/io/music-config";
import {
	bedtimeMusicSiteSchema,
	isMusicKey,
	musicConfigSchema,
	musicInputSchema,
} from "../../src/lib/pipeline/music";
import siteFile from "../../src/lib/player/bedtime-music.json";

// `pnpm pipeline music` (add-audio-bookends, owner decision 2026-12-02): the
// bedtime track is prepared ONCE as a seamless, normalized loop the player
// plays after an episode. Pinned here: the input schema, the loop seam, the
// normalization, the two bucket placements and the two written records.

describe("music schemas", () => {
	it("requires the licence and the source; defaults to a 4 s crossfade at −24 LUFS", () => {
		const parsed = musicInputSchema.parse({ source: "https://example.org", licence: "CC0" });
		expect(parsed).toMatchObject({ crossfadeS: 4, targetLufs: -24 });
		expect(musicInputSchema.safeParse({ source: "x", licence: "" }).success).toBe(false);
		expect(musicInputSchema.safeParse({ source: " ", licence: "CC0" }).success).toBe(false);
	});

	it("keeps the target at or under −22 LUFS", () => {
		const base = { source: "x", licence: "CC0" };
		expect(musicInputSchema.safeParse({ ...base, targetLufs: -21.9 }).success).toBe(false);
		expect(musicInputSchema.safeParse({ ...base, targetLufs: -22 }).success).toBe(true);
	});

	it("the committed site file parses (no track until the owner prepares one)", () => {
		expect(bedtimeMusicSiteSchema.parse(siteFile)).toEqual(siteFile);
		expect(isMusicKey("music/bedtime-v3.mp3")).toBe(true);
		expect(isMusicKey("music/source/bedtime-v3.wav")).toBe(false);
	});
});

// --- ffmpeg fixtures --------------------------------------------------------

function ffmpeg(args: string[]): Promise<void> {
	return new Promise((resolve, reject) => {
		execFile("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], (error, _o, stderr) =>
			error ? reject(new Error(stderr)) : resolve(),
		);
	});
}

/** Decode a file to mono float32 samples at 44.1 kHz. */
function decode(file: string): Promise<Float32Array> {
	return new Promise((resolve, reject) => {
		execFile(
			"ffmpeg",
			[
				"-hide_banner",
				"-loglevel",
				"error",
				"-i",
				file,
				"-ac",
				"1",
				"-ar",
				"44100",
				"-f",
				"f32le",
				"-",
			],
			{ encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
			(error, stdout) => {
				if (error) {
					reject(error);
					return;
				}
				const copy = new Uint8Array(stdout);
				resolve(new Float32Array(copy.buffer, 0, Math.floor(copy.byteLength / 4)));
			},
		);
	});
}

function memoryObjects(): ObjectStore & {
	objects: Map<string, Uint8Array<ArrayBuffer>>;
	puts: string[];
} {
	const objects = new Map<string, Uint8Array<ArrayBuffer>>();
	const puts: string[] = [];
	return {
		objects,
		puts,
		put: async (key, body) => {
			puts.push(key);
			objects.set(key, typeof body === "string" ? new TextEncoder().encode(body) : body);
		},
		get: async (key) => {
			const body = objects.get(key);
			if (!body) {
				throw new Error(`missing ${key}`);
			}
			return body;
		},
		getText: async (key) => new TextDecoder().decode(objects.get(key)),
		head: async (key) => (objects.has(key) ? { bytes: 1, contentType: "audio/mpeg" } : null),
		delete: async (key) => {
			objects.delete(key);
		},
		listKeys: async (prefix) => [...objects.keys()].filter((key) => key.startsWith(prefix)),
	};
}

let dir: string;
let sineTrack: string;
let musicTrack: string;
let shortTrack: string;

beforeAll(async () => {
	dir = await mkdtemp(join(tmpdir(), "fabaluna-music-test-"));
	sineTrack = join(dir, "sine.wav");
	musicTrack = join(dir, "music.wav");
	shortTrack = join(dir, "short.wav");
	await ffmpeg([
		"-y",
		"-f",
		"lavfi",
		"-i",
		"sine=frequency=440:duration=12",
		"-ac",
		"1",
		sineTrack,
	]);
	// A LOUD "track": pink noise + a tone — the preparation must pull it down.
	await ffmpeg([
		"-y",
		"-f",
		"lavfi",
		"-i",
		"anoisesrc=color=pink:amplitude=0.8:duration=24:seed=5",
		"-f",
		"lavfi",
		"-i",
		"sine=frequency=220:duration=24",
		"-filter_complex",
		"[0:a][1:a]amix=inputs=2:normalize=0[out]",
		"-map",
		"[out]",
		"-ac",
		"2",
		musicTrack,
	]);
	await ffmpeg(["-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=10", shortTrack]);
}, 30_000);

afterAll(async () => {
	await rm(dir, { recursive: true, force: true });
});

describe("buildLoop: the seamless seam", () => {
	it("loop = T[c..D] with its tail crossfaded into T[0..c]: length D − c, continuous at the wrap", async () => {
		const loop = join(dir, "loop.wav");
		await buildLoop({ ffmpegBin: "ffmpeg", input: sineTrack, output: loop, crossfadeS: 2 });
		const samples = await decode(loop);
		// Length: 12 − 2 = 10 s.
		expect(samples.length / 44100).toBeCloseTo(10, 2);
		// The wrap (last sample → first sample) is continuous: no larger than
		// the sine's own largest sample-to-sample step (amplitude ~0.125,
		// 440 Hz → max step ≈ 0.125 · 2π · 440 / 44100 ≈ 0.0078).
		let maxStep = 0;
		for (let i = 1; i < samples.length; i++) {
			maxStep = Math.max(maxStep, Math.abs(samples[i] - samples[i - 1]));
		}
		const wrapStep = Math.abs(samples[0] - samples[samples.length - 1]);
		expect(wrapStep).toBeLessThanOrEqual(maxStep * 1.05);
		// The loop's last samples ARE the source's T[c − ε]: the loop's start
		// T[c] continues them, so the wrap equals the source's own step there.
		const source = await decode(sineTrack);
		const c = 2 * 44100;
		expect(samples[0]).toBeCloseTo(source[c], 3);
		expect(samples[samples.length - 1]).toBeCloseTo(source[c - 1], 2);
	});
});

describe("prepareMusic", { timeout: 60_000 }, () => {
	it("publishes the normalized loop, keeps the source private, writes both records; same input is a no-op", async () => {
		const privateStore = memoryObjects();
		const publicStore = memoryObjects();
		const io = { privateStore, publicStore } as unknown as PipelineIo;
		const configFile = join(dir, "bedtime.json");
		const site = join(dir, "bedtime-music.json");
		const result = await prepareMusic(io, {
			file: musicTrack,
			source: "https://example.org/lullaby",
			licence: "CC BY 4.0 (commercial + podcast distribution permitted)",
			licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
			attribution: "Lullaby by Example Artist",
			configFile,
			siteFile: site,
		});
		expect(result.uploaded).toBe(true);
		const { config } = result;
		expect(config).toMatchObject({
			id: "bedtime",
			version: 1,
			publicKey: "music/bedtime-v1.mp3",
			sourceKey: "music/source/bedtime-v1.wav",
			crossfadeS: 4,
			targetLufs: -24,
		});
		expect(config.durationS).toBeCloseTo(20, 1); // 24 − 4
		expect(Math.abs(config.lufs - -24)).toBeLessThanOrEqual(1);
		expect(config.truePeakDbtp).toBeLessThanOrEqual(-1.5);
		const source = await readFile(musicTrack);
		expect(config.sourceSha256).toBe(createHash("sha256").update(source).digest("hex"));

		// Placement: the loop is public, the original + provenance private.
		expect(publicStore.puts).toEqual(["music/bedtime-v1.mp3"]);
		expect(privateStore.puts).toEqual([
			"music/source/bedtime-v1.wav",
			"music/source/bedtime-v1.wav.json",
		]);
		const loopBytes = publicStore.objects.get("music/bedtime-v1.mp3") as Uint8Array;
		expect(config.loopSha256).toBe(createHash("sha256").update(loopBytes).digest("hex"));

		// The records.
		expect(musicConfigSchema.parse(await readMusicConfig(configFile))).toEqual(config);
		expect(JSON.parse(await readFile(site, "utf8"))).toEqual({
			track: { key: "music/bedtime-v1.mp3", version: 1, durationS: config.durationS },
		});

		// The same source and settings again: nothing uploaded, same version.
		const again = await prepareMusic(io, {
			file: musicTrack,
			source: "https://example.org/lullaby",
			licence: "CC BY 4.0",
			configFile,
			siteFile: site,
		});
		expect(again).toMatchObject({ unchanged: true, uploaded: false });
		expect(again.config.version).toBe(1);
		expect(publicStore.puts).toHaveLength(1);

		// The other environment (its own, empty buckets): the recorded version
		// is rebuilt byte-identically and uploaded there under the same key.
		const otherPublic = memoryObjects();
		const otherPrivate = memoryObjects();
		const other = await prepareMusic(
			{ privateStore: otherPrivate, publicStore: otherPublic } as unknown as PipelineIo,
			{
				file: musicTrack,
				source: "https://example.org/lullaby",
				licence: "CC BY 4.0",
				configFile,
				siteFile: site,
			},
		);
		expect(other).toMatchObject({ unchanged: true, uploaded: true });
		expect(other.config).toEqual(config);
		expect(otherPublic.puts).toEqual(["music/bedtime-v1.mp3"]);
		expect(otherPublic.objects.get("music/bedtime-v1.mp3")).toEqual(loopBytes);
		expect(otherPrivate.puts).toEqual([
			"music/source/bedtime-v1.wav",
			"music/source/bedtime-v1.wav.json",
		]);
	});

	it("a dry run builds and measures but uploads and writes nothing", async () => {
		const privateStore = memoryObjects();
		const publicStore = memoryObjects();
		const io = { privateStore, publicStore } as unknown as PipelineIo;
		const configFile = join(dir, "dry.json");
		const result = await prepareMusic(io, {
			file: musicTrack,
			source: "x",
			licence: "CC0",
			dryRun: true,
			configFile,
			siteFile: join(dir, "dry-site.json"),
		});
		expect(result.uploaded).toBe(false);
		expect(result.config.publicKey).toBe("music/bedtime-v1.mp3");
		expect(privateStore.puts).toEqual([]);
		expect(publicStore.puts).toEqual([]);
		expect(await readMusicConfig(configFile)).toBeNull();
	});

	it("refuses a missing licence, a too-short track or an unknown format BEFORE any upload", async () => {
		const privateStore = memoryObjects();
		const publicStore = memoryObjects();
		const io = { privateStore, publicStore } as unknown as PipelineIo;
		const paths = {
			configFile: join(dir, "refused.json"),
			siteFile: join(dir, "refused-site.json"),
		};
		await expect(
			prepareMusic(io, { file: musicTrack, source: "x", licence: "", ...paths }),
		).rejects.toThrow(/licence/);
		await expect(
			prepareMusic(io, { file: shortTrack, source: "x", licence: "CC0", ...paths }),
		).rejects.toThrow(/at least 20 s/);
		await expect(
			prepareMusic(io, { file: join(dir, "track.txt"), source: "x", licence: "CC0", ...paths }),
		).rejects.toThrow(/unsupported audio format/);
		expect(privateStore.puts).toEqual([]);
		expect(publicStore.puts).toEqual([]);
	});
});
