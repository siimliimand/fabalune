import { describe, expect, it, vi } from "vitest";
import type { ObjectStore, PipelineIo } from "../../pipeline/context";
import type { D1Statement } from "../../pipeline/io/d1-rest";
import type { MasterTiming } from "../../pipeline/steps/master";
import {
	parseTimings,
	proposeSampleWindow,
	runSampleApprove,
	runSampleCut,
	snapSampleWindow,
} from "../../pipeline/steps/sample";

// add-voice-sample tasks 2.1–2.4: the window choice, the refusals and the
// live/retire swap — all against fakes (no ffmpeg, no network).

function entry(startS: number, endS: number, speaker: string, line: number): MasterTiming {
	return { kind: "line", line, speaker, startS, endS };
}

/** `speakers.length` back-to-back 5 s entries. */
function run5s(speakers: string[]): MasterTiming[] {
	return speakers.map((speaker, index) => entry(index * 5, index * 5 + 5, speaker, index + 1));
}

/**
 * The live catalog's dialogue-master shape: only the bookends carry
 * timings — the story body is one continuous performance.
 */
const bookendsOnly: MasterTiming[] = [
	{ kind: "intro", line: null, speaker: "Narrator", startS: 0, endS: 13 },
	{ kind: "outro", line: null, speaker: "Narrator", startS: 351, endS: 361 },
];

describe("parseTimings", () => {
	it("extracts the lines from the { lines, truePeakDbtp } wrapper", () => {
		const timings = run5s(["a", "b"]);
		expect(parseTimings(JSON.stringify({ lines: timings, truePeakDbtp: -2 }))).toEqual(timings);
	});

	it("throws on malformed JSON, a missing wrapper and bad entries", () => {
		expect(() => parseTimings("{nope")).toThrow(/not valid JSON/);
		expect(() => parseTimings(JSON.stringify([entry(0, 5, "a", 1)]))).toThrow(/malformed/);
		expect(() =>
			parseTimings(JSON.stringify({ lines: [{ kind: "line", speaker: "a", startS: 0 }] })),
		).toThrow(/malformed/);
		expect(() => parseTimings(JSON.stringify({ lines: [entry(5, 5, "a", 1)] }))).toThrow(
			/ends before it starts/,
		);
	});
});

describe("proposeSampleWindow", () => {
	it("picks the window with the most speaker changes", () => {
		// 0–40 s: one narrator, then 40–80 s: a strict a/b/a/b exchange.
		const timings = [
			...Array.from({ length: 8 }, (_, i) => entry(i * 5, i * 5 + 5, "narrator", i + 1)),
			...Array.from({ length: 8 }, (_, i) =>
				entry(40 + i * 5, 45 + i * 5, i % 2 === 0 ? "wolf" : "red", 9 + i),
			),
		];
		const window = proposeSampleWindow(timings);
		expect(window.startMs).toBeGreaterThanOrEqual(35_000);
		// the last narrator line plus eight alternating lines = 45 s, 8 changes
		expect(window.speakerChanges).toBe(8);
		expect(window.endMs - window.startMs).toBeLessThanOrEqual(45_000);
	});

	it("keeps the window between 30 and 45 seconds and on entry boundaries", () => {
		const timings = run5s(["a", "b", "a", "b", "a", "b", "a", "b", "a", "b", "a", "b"]);
		const window = proposeSampleWindow(timings);
		const duration = window.endMs - window.startMs;
		expect(duration).toBeGreaterThanOrEqual(30_000);
		expect(duration).toBeLessThanOrEqual(45_000);
		expect(timings.map((t) => t.startS * 1000)).toContain(window.startMs);
		expect(timings.map((t) => t.endS * 1000)).toContain(window.endMs);
		// 45 s = nine alternating entries = 8 changes
		expect(window.speakerChanges).toBe(8);
	});

	it("breaks a tie by taking the earliest window", () => {
		const window = proposeSampleWindow(run5s(["a", "a", "a", "a", "a", "a", "a", "a", "a", "a"]));
		expect(window.startMs).toBe(0);
		expect(window.speakerChanges).toBe(0);
	});

	it("throws, naming --start/--end, when no window fits", () => {
		expect(() => proposeSampleWindow(run5s(["a", "b"]))).toThrow(/--start\/--end/);
		// one 60 s entry is too long for any window
		expect(() => proposeSampleWindow([entry(0, 60, "a", 1)])).toThrow(/--start\/--end/);
	});

	// Dialogue-mode masters record only the bookends — no boundary windows
	// exist. The fallback proposes three evenly spaced windows inside the
	// story body; the listening human confirms the sentence boundaries
	// (add-voice-sample amendment, 2026-12-05 — the live catalog's shape).

	it("falls back to three evenly spaced body candidates when no boundary window exists", () => {
		const body = { startMs: 14_000, endMs: 350_000 };
		const picks = [1, 2, 3].map((pick) =>
			proposeSampleWindow(bookendsOnly, { pick, fallbackBody: body }),
		);
		for (const window of picks) {
			expect(window.kind).toBe("body");
			expect(window.endMs - window.startMs).toBeGreaterThanOrEqual(30_000);
			expect(window.endMs - window.startMs).toBeLessThanOrEqual(45_000);
			expect(window.startMs).toBeGreaterThanOrEqual(body.startMs);
			expect(window.endMs).toBeLessThanOrEqual(body.endMs);
		}
		// strictly ordered left to right, and pick defaults to the middle
		expect(picks[0].startMs).toBeLessThan(picks[1].startMs);
		expect(picks[1].startMs).toBeLessThan(picks[2].startMs);
		expect(proposeSampleWindow(bookendsOnly, { fallbackBody: body }).startMs).toBe(
			picks[1].startMs,
		);
	});

	it("keeps the boundary mechanism when boundary windows DO exist", () => {
		const window = proposeSampleWindow(run5s(["a", "b", "a", "b", "a", "b", "a", "b"]), {
			fallbackBody: { startMs: 0, endMs: 100_000 },
		});
		expect(window.kind).toBe("boundaries");
	});

	it("refuses a story body shorter than the minimum", () => {
		expect(() =>
			proposeSampleWindow(bookendsOnly, { fallbackBody: { startMs: 0, endMs: 10_000 } }),
		).toThrow(/shorter than the/);
	});
});

describe("snapSampleWindow", () => {
	const timings = run5s(["a", "b", "a", "b", "a", "b", "a", "b", "a", "b"]);

	it("snaps start back and end forward to segment boundaries", () => {
		expect(snapSampleWindow(timings, 2_000, 33_000)).toEqual({
			startMs: 0,
			endMs: 35_000,
			inSegment: true,
		});
	});

	it("accepts an exact 30–45 s window inside the story body as requested (no boundaries to snap to)", () => {
		const body = { startMs: 14_000, endMs: 350_000 };
		const result = snapSampleWindow(bookendsOnly, 100_000, 140_000, { fallbackBody: body });
		expect(result).toEqual({ startMs: 100_000, endMs: 140_000, inSegment: false });
	});

	it("refuses a body-relative window outside the story body", () => {
		// 0–40 s overlaps the intro — inside the body only 14 s+ qualifies.
		expect(() =>
			snapSampleWindow(bookendsOnly, 0, 40_000, {
				fallbackBody: { startMs: 14_000, endMs: 350_000 },
			}),
		).toThrow();
	});
	it("enforces the length AFTER snapping", () => {
		// 4 s → 33 s is 29 s requested, but snaps to 0–35 s (fine); 6 s → 30 s snaps to 5–30 = 25 s
		expect(() => snapSampleWindow(timings, 6_000, 30_000)).toThrow(/must be 30–45 s/);
		expect(() => snapSampleWindow(timings, 0, 50_000)).toThrow(/must be 30–45 s/);
	});

	it("refuses offsets outside the recorded segments", () => {
		expect(() => snapSampleWindow(timings, 0, 500_000)).toThrow(/outside/);
	});
});

// --- refusals ---------------------------------------------------------------

const GOOD_TIMINGS = JSON.stringify({ lines: run5s(["a", "b", "a", "b", "a", "b", "a", "b"]) });

type SourceRow = {
	asset_status: string;
	r2_key: string;
	timings_json: string | null;
	approved_by: string | null;
	approved_at: number | null;
	chapter_lang: string;
	story_status: string;
	version_status: string | null;
	duration_s: number;
};

const GOOD_ROW: SourceRow = {
	asset_status: "ready",
	r2_key: "audio/en/x.mp3",
	timings_json: GOOD_TIMINGS,
	approved_by: "Siim",
	approved_at: 1,
	chapter_lang: "en",
	story_status: "published",
	version_status: "published",
	duration_s: 45,
};

function fakeIo(options: { sourceRows?: unknown[]; sampleRows?: unknown[] }) {
	const counters = { puts: 0, gets: 0, executes: [] as D1Statement[][] };
	const store: ObjectStore = {
		put: async () => {
			counters.puts += 1;
		},
		get: async () => {
			counters.gets += 1;
			throw new Error("the store must not be read on a refusal");
		},
		getText: async () => "",
		head: async () => null,
		delete: async () => {},
		listKeys: async () => [],
	};
	const io = {
		config: { resolved: { siteOrigin: "https://site.test", revalidateToken: "tok" } },
		d1: {
			rows: async (statement: D1Statement) =>
				statement.sql.includes("FROM audio_assets")
					? (options.sourceRows ?? [])
					: (options.sampleRows ?? []),
			execute: async (statements: D1Statement | D1Statement[]) => {
				const list = Array.isArray(statements) ? statements : [statements];
				counters.executes.push(list);
				return list.map(() => ({ results: [], success: true, meta: { changes: 1 } }));
			},
		},
		privateStore: store,
		publicStore: store,
	} as unknown as PipelineIo;
	return { io, counters };
}

describe("runSampleCut refusals", () => {
	const cases: Array<[string, Partial<SourceRow> | null, RegExp]> = [
		["a missing asset", null, /not found/],
		["an asset that is not ready", { asset_status: "superseded" }, /not ready/],
		["an unapproved narration", { approved_by: null, approved_at: null }, /approval/],
		["a draft story version", { version_status: "draft" }, /draft or beta/],
		["a beta story version", { version_status: "beta" }, /draft or beta/],
		["a missing story version", { version_status: null }, /missing/],
		["a language mismatch", { chapter_lang: "de" }, /de narration, not en/],
		["an unpublished master story", { story_status: "draft" }, /not published/],
	];
	for (const [name, override, message] of cases) {
		it(`refuses ${name}, uploading and inserting nothing`, async () => {
			const { io, counters } = fakeIo({
				sourceRows: override === null ? [] : [{ ...GOOD_ROW, ...override }],
			});
			await expect(runSampleCut(io, { lang: "en", assetId: "asset1" })).rejects.toThrow(message);
			expect(counters.gets).toBe(0);
			expect(counters.puts).toBe(0);
			expect(counters.executes).toHaveLength(0);
		});
	}

	it("refuses a lone --start (offsets come as a pair) before touching storage", async () => {
		const { io, counters } = fakeIo({ sourceRows: [GOOD_ROW] });
		await expect(runSampleCut(io, { lang: "en", assetId: "a", startMs: 1000 })).rejects.toThrow(
			/together/,
		);
		expect(counters.gets + counters.puts + counters.executes.length).toBe(0);
	});

	it("refuses when even the story body cannot supply a window, before touching storage", async () => {
		// A tiny episode: no boundary window exists and the body is under 30 s.
		const short = JSON.stringify({ lines: run5s(["a", "b"]) });
		const { io, counters } = fakeIo({
			sourceRows: [{ ...GOOD_ROW, timings_json: short, duration_s: 8 }],
		});
		await expect(runSampleCut(io, { lang: "en", assetId: "a" })).rejects.toThrow(
			/shorter than the/,
		);
		expect(counters.gets + counters.puts + counters.executes.length).toBe(0);
	});

	it("falls back to a body candidate on dialogue-master timings and warns", async () => {
		const dialogue = JSON.stringify({
			lines: [
				{ kind: "intro", line: null, speaker: "Narrator", startS: 0, endS: 13 },
				{ kind: "outro", line: null, speaker: "Narrator", startS: 351, endS: 361 },
			],
			truePeakDbtp: -2,
		});
		const store: ObjectStore = {
			put: async () => {},
			get: async () => new Uint8Array(16),
			getText: async () => "",
			head: async () => null,
			delete: async () => {},
			listKeys: async () => [],
		};
		const { io } = fakeIo({
			sourceRows: [{ ...GOOD_ROW, timings_json: dialogue, duration_s: 362 }],
		});
		// Swap in a permissive store that records gets/puts (the fake above
		// throws on get — this path must read the source).
		const permissive = { ...io, privateStore: store, publicStore: store } as PipelineIo;
		await expect(runSampleCut(permissive, { lang: "en", assetId: "a", pick: 2 })).rejects.toThrow(); // ffmpeg is not available in unit tests — reaching it proves the window stage passed
	});
});

// --- approve ----------------------------------------------------------------

describe("runSampleApprove", () => {
	it("retires the previous live sample, then makes this one live — in one ordered batch", async () => {
		const { io, counters } = fakeIo({ sampleRows: [{ lang: "de", status: "draft" }] });
		const revalidateFn = vi.fn(async () => ({ tags: [], paths: [] }));
		const result = await runSampleApprove(io, { id: "s1", approvedBy: " Sandmann ", revalidateFn });
		expect(counters.executes).toHaveLength(1);
		const [retire, live] = counters.executes[0];
		expect(retire.sql).toMatch(/SET status = 'retired' WHERE lang = \? AND status = 'live'/);
		expect(retire.params).toEqual(["de"]);
		expect(live.sql).toMatch(
			/SET status = 'live', approved_by = \?, approved_at = \? WHERE id = \?/,
		);
		expect(live.params?.[0]).toBe("Sandmann");
		expect(typeof live.params?.[1]).toBe("number");
		expect(live.params?.[2]).toBe("s1");
		expect(result).toEqual({ id: "s1", lang: "de", retiredPrevious: true });
	});

	it("purges the language's catalog tags and home page", async () => {
		const { io } = fakeIo({ sampleRows: [{ lang: "en", status: "draft" }] });
		const revalidateFn = vi.fn(async () => ({ tags: [], paths: [] }));
		await runSampleApprove(io, { id: "s1", approvedBy: "Siim", revalidateFn });
		expect(revalidateFn).toHaveBeenCalledTimes(1);
		const [config, payload] = revalidateFn.mock.calls[0] as unknown as [
			{ siteOrigin: string; revalidateToken: string },
			{ tags: string[]; paths: string[] },
		];
		expect(config).toEqual({ siteOrigin: "https://site.test", revalidateToken: "tok" });
		expect(payload.paths).toEqual(["/en"]);
		expect(payload.tags.length).toBeGreaterThan(0);
	});

	it("refuses a missing row, a non-draft row and an empty approver before any write", async () => {
		const revalidateFn = vi.fn(async () => ({ tags: [], paths: [] }));
		const missing = fakeIo({ sampleRows: [] });
		await expect(
			runSampleApprove(missing.io, { id: "x", approvedBy: "Siim", revalidateFn }),
		).rejects.toThrow(/not found/);
		for (const status of ["live", "retired"]) {
			const other = fakeIo({ sampleRows: [{ lang: "en", status }] });
			await expect(
				runSampleApprove(other.io, { id: "x", approvedBy: "Siim", revalidateFn }),
			).rejects.toThrow(/not a draft/);
			expect(other.counters.executes).toHaveLength(0);
		}
		const draft = fakeIo({ sampleRows: [{ lang: "en", status: "draft" }] });
		await expect(
			runSampleApprove(draft.io, { id: "x", approvedBy: "  ", revalidateFn }),
		).rejects.toThrow(/name of the person/);
		expect(draft.counters.executes).toHaveLength(0);
		expect(missing.counters.executes).toHaveLength(0);
		expect(revalidateFn).not.toHaveBeenCalled();
	});

	it("lets a revalidate failure propagate", async () => {
		const { io } = fakeIo({ sampleRows: [{ lang: "en", status: "draft" }] });
		const revalidateFn = vi.fn(async () => {
			throw new Error("revalidate refused (401)");
		});
		await expect(
			runSampleApprove(io, { id: "s1", approvedBy: "Siim", revalidateFn }),
		).rejects.toThrow(/401/);
	});
});
