import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type PipelineConfig, pipelineFileSchema, type ResolvedEnv } from "../../pipeline/config";
import type { D1Database, ObjectStore, PipelineIo } from "../../pipeline/context";
import type { D1Statement } from "../../pipeline/io/d1-rest";
import { createManifest, type Manifest, readManifest } from "../../pipeline/io/manifest";
import { composeChapterText, recapsKey } from "../../pipeline/io/recaps";
import type { StateStore } from "../../pipeline/io/store";
import type { BookendsLookup } from "../../pipeline/steps/bookends";
import { type PublishOptions, runPublish } from "../../pipeline/steps/publish";

// The bookends contract (steps/bookends.ts) is mocked: each test controls
// the current approval (add-audio-bookends).
const bookendsMock = vi.hoisted(() => ({
	approved: {
		intro: "Hello, little one.",
		outro: "Goodnight.",
		digest: "approval-1",
		approvedBy: "Sim",
		approvedAt: "2026-12-02T00:00:00.000Z",
	},
	lookup: null as null | ((n: number) => BookendsLookup),
}));
vi.mock("../../pipeline/steps/bookends", () => ({
	bookendsApprovalKey: (n: number) => `bookends:approval:ch${n}`,
	readApprovedBookends: async (_io: unknown, _manifest: unknown, n: number) =>
		bookendsMock.lookup?.(n) ?? { ok: true, bookends: { ...bookendsMock.approved } },
}));

// runPublish end to end over in-memory fakes: the reviewer rule (beta vs
// published), recaps reaching the gate, QA bound to the master digest, the
// uploads → D1 → revalidate order, digest-bound versioning, tale placement
// and the per-mode cost/model accounting.

type Event = string;

function sha(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function utf8(text: string): Uint8Array {
	return new TextEncoder().encode(text);
}

function memoryState(): StateStore & { files: Map<string, string> } {
	const files = new Map<string, string>();
	return {
		files,
		read: async (key) => files.get(key) ?? null,
		write: async (key, contents) => {
			files.set(key, contents);
		},
		list: async (prefix) => [...files.keys()].filter((key) => key.startsWith(prefix)).sort(),
	};
}

function memoryObjects(
	name: string,
	events: Event[],
): ObjectStore & { objects: Map<string, Uint8Array<ArrayBuffer>> } {
	const objects = new Map<string, Uint8Array<ArrayBuffer>>();
	return {
		objects,
		put: async (key, body) => {
			events.push(`put:${name}:${key}`);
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
			events.push(`delete:${name}:${key}`);
			objects.delete(key);
		},
		listKeys: async (prefix) => [...objects.keys()].filter((key) => key.startsWith(prefix)),
	};
}

type Fixture = {
	storyType: "tale" | "book";
	freeChapters: number;
	chapters: Array<{ number: number; text: string }>;
	reviewedBy?: string | null;
	maxVersion?: number;
};

function fakeD1(
	fixture: Fixture,
	events: Event[],
): D1Database & { executed: D1Statement[]; fixture: Fixture } {
	const executed: D1Statement[] = [];
	return {
		executed,
		fixture,
		rows: async (statement) => {
			const sql = statement.sql;
			let rows: unknown[] = [];
			if (/FROM stories WHERE id/.test(sql)) {
				rows = [
					{
						id: "story-1",
						type: fixture.storyType,
						free_chapters: fixture.freeChapters,
						status: "draft",
						source_collection: "Grimm",
					},
				];
			} else if (/reviewed_by FROM story_i18n/.test(sql)) {
				rows = [
					{
						edited_by: "Sim",
						about_md: "About this tale.",
						slug: "rig-story",
						status: "draft",
						reviewed_by: fixture.reviewedBy ?? null,
					},
				];
			} else if (/SELECT edited_by FROM story_i18n/.test(sql)) {
				rows = [{ edited_by: "Sim" }];
			} else if (/similarity_flag/.test(sql)) {
				rows = fixture.chapters.map((chapter) => ({
					number: chapter.number,
					chapter_i18n_id: `ci-${chapter.number}`,
					similarity_flag: 0,
					text_md: chapter.text,
				}));
			} else if (/MAX\(version\)/.test(sql)) {
				rows = [{ max_version: fixture.maxVersion ?? 0 }];
			}
			return rows as never[];
		},
		execute: async (input) => {
			const list = Array.isArray(input) ? input : [input];
			for (const statement of list) {
				events.push(`d1:${statement.sql.trim().split(/\s+/).slice(0, 3).join(" ")}`);
				executed.push(statement);
			}
			return [];
		},
	};
}

function config(overrides: Partial<ResolvedEnv> = {}): PipelineConfig {
	const parsed = pipelineFileSchema.parse({
		CLOUDFLARE_ACCOUNT_ID: "a",
		CLOUDFLARE_API_TOKEN: "t",
		R2_ACCESS_KEY_ID: "k",
		R2_SECRET_ACCESS_KEY: "s",
		D1_DATABASE_ID_STAGING: "db-staging",
		D1_DATABASE_ID_PRODUCTION: "db-prod",
		R2_PUBLIC_BUCKET_STAGING: "pub-s",
		R2_PUBLIC_BUCKET_PRODUCTION: "pub-p",
		R2_PRIVATE_BUCKET_STAGING: "priv-s",
		R2_PRIVATE_BUCKET_PRODUCTION: "priv-p",
		ELEVENLABS_MODEL: "line-model",
		ELEVENLABS_DIALOGUE_MODEL: "dialogue-model",
	});
	return {
		...parsed,
		resolved: {
			env: "staging",
			d1DatabaseId: "db-staging",
			publicBucket: "pub-s",
			privateBucket: "priv-s",
			siteOrigin: "https://staging.example",
			revalidateToken: "token",
			...overrides,
		},
	};
}

let events: Event[];

beforeEach(() => {
	events = [];
	bookendsMock.lookup = null;
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: { body: string }) => {
			events.push(`revalidate:${url}`);
			const body = JSON.parse(init.body) as { tags: string[]; paths: string[] };
			return new Response(JSON.stringify({ revalidated: true, ...body }), { status: 200 });
		}),
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

function buildIo(fixture: Fixture, resolved: Partial<ResolvedEnv> = {}) {
	const d1 = fakeD1(fixture, events);
	const io: PipelineIo = {
		config: config(resolved),
		d1,
		privateStore: memoryObjects("private", events),
		publicStore: memoryObjects("public", events),
		state: memoryState(),
		elevenlabs: null,
		llm: null,
	};
	return { io, d1 };
}

/** A manifest with source recorded and, per chapter, master + qa + voice. */
async function seedAudio(
	io: PipelineIo,
	manifest: Manifest,
	chapterNumbers: number[],
	options: {
		masterBytes?: (n: number) => Uint8Array<ArrayBuffer>;
		qaDigest?: (n: number, masterDigest: string) => string | undefined;
		voiceMode?: "line" | "dialogue";
		/** A pre-bookends (chain v5) master: no recorded bookends. */
		legacyMaster?: boolean;
	} = {},
): Promise<Manifest> {
	const next = structuredClone(manifest);
	next.items["source:artifact"] = {
		status: "done",
		inputHash: "src",
		attempts: 0,
		costMicrosUsd: null,
		output: null,
		error: null,
	};
	const mode = options.voiceMode ?? "dialogue";
	next.steps.voice = { doneAt: "2026-12-01T00:00:00.000Z", blocked: null, mode };
	for (const n of chapterNumbers) {
		const bytes = options.masterBytes?.(n) ?? new Uint8Array([1, 2, 3, n]);
		const masterKey = `pipeline/${manifest.storySlug}/${manifest.lang}/master/ch${n}.mp3`;
		await io.privateStore.put(masterKey, bytes, "audio/mpeg");
		events.length = 0;
		const masterDigest = sha(bytes);
		next.items[`master:ch${n}`] = {
			status: "done",
			inputHash: `plan-${n}`,
			attempts: 0,
			costMicrosUsd: 10,
			output: {
				masterKey,
				masterDigest,
				bytes: bytes.length,
				timings: [
					{ kind: "intro", line: null, speaker: "Narrator", startS: 0, endS: 2 },
					{ kind: "line", line: 1, speaker: "Narrator", startS: 2.8, endS: 50 },
					{ kind: "outro", line: null, speaker: "Narrator", startS: 51, endS: 53.25 },
				],
				...(options.legacyMaster
					? {}
					: {
							bookends: {
								approvalDigest: "approval-1",
								intro: { segmentKey: "i", textSha256: sha(utf8(bookendsMock.approved.intro)) },
								outro: { segmentKey: "o", textSha256: sha(utf8(bookendsMock.approved.outro)) },
							},
						}),
			},
			error: null,
		};
		next.items[`voice:ch${n}:bookend:intro`] = {
			status: "done",
			inputHash: "bi",
			attempts: 1,
			costMicrosUsd: 3,
			output: { segmentKey: "i" },
			error: null,
		};
		next.items[`voice:ch${n}:bookend:outro`] = {
			status: "done",
			inputHash: "bo",
			attempts: 1,
			costMicrosUsd: 4,
			output: { segmentKey: "o" },
			error: null,
		};
		next.items[`qa:ch${n}`] = {
			status: "done",
			inputHash: masterDigest,
			attempts: 0,
			costMicrosUsd: 100,
			output: {
				passed: true,
				masterDigest: options.qaDigest ? options.qaDigest(n, masterDigest) : masterDigest,
				finalLufs: -16,
				finalTruePeakDbtp: -1.6,
				finalDurationS: 60,
			},
			error: null,
		};
		next.items[`voice:ch${n}:chunk:1`] = {
			status: "done",
			inputHash: "c",
			attempts: 1,
			costMicrosUsd: 1000,
			output: { segmentKey: "k", model: "dialogue-model-recorded" },
			error: null,
		};
		next.items[`voice:ch${n}:line:1`] = {
			status: "done",
			inputHash: "l",
			attempts: 1,
			costMicrosUsd: 5,
			output: { segmentKey: "k2" },
			error: null,
		};
	}
	return next;
}

function options(overrides: Partial<PublishOptions> = {}): PublishOptions {
	return {
		lang: "en",
		editedBy: "Sim",
		approvedBy: "Sim",
		allowOutOfRange: true,
		dryRun: false,
		...overrides,
	};
}

function storyI18nUpdate(d1: { executed: D1Statement[] }): D1Statement | undefined {
	return d1.executed.find((statement) => statement.sql.startsWith("UPDATE story_i18n"));
}

function taleManifest(lang = "en"): Manifest {
	return createManifest({
		storySlug: "rig-story",
		lang,
		originLang: "en",
		storyType: "tale",
		chapterNumbers: [1],
	});
}

describe("publish: reviewer sign-off (localization review before indexing)", () => {
	it("a non-origin version without --reviewed-by publishes as beta", async () => {
		const { io, d1 } = buildIo({
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Es war einmal." }],
		});
		const manifest = await seedAudio(io, taleManifest("de"), [1]);
		const result = await runPublish(io, manifest, options({ lang: "de" }));
		expect(result.refused).toBe(false);
		expect(result.versionStatus).toBe("beta");
		const update = storyI18nUpdate(d1);
		expect(update?.params?.[0]).toBe("beta");
		expect(update?.sql).not.toContain("reviewed_by");
		const chapterUpdate = d1.executed.find((s) => s.sql.startsWith("UPDATE chapter_i18n"));
		expect(chapterUpdate?.params?.[0]).toBe("beta");
	});

	it("--reviewed-by records reviewed_by/reviewed_at and publishes as published", async () => {
		const { io, d1 } = buildIo({
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Es war einmal." }],
		});
		const manifest = await seedAudio(io, taleManifest("de"), [1]);
		const result = await runPublish(io, manifest, options({ lang: "de", reviewedBy: "Sandmann" }));
		expect(result.versionStatus).toBe("published");
		const update = storyI18nUpdate(d1);
		expect(update?.sql).toContain("reviewed_by = ?, reviewed_at = ?");
		expect(update?.params?.[0]).toBe("published");
		expect(update?.params?.[2]).toBe("Sandmann");
		expect(typeof update?.params?.[3]).toBe("number");
	});

	it("the origin language follows the same rule (the spec names no exception)", async () => {
		const { io, d1 } = buildIo({
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Once upon a time." }],
		});
		const manifest = await seedAudio(io, taleManifest(), [1]);
		const result = await runPublish(io, manifest, options());
		expect(result.versionStatus).toBe("beta");
		expect(storyI18nUpdate(d1)?.params?.[0]).toBe("beta");
	});

	it("re-publishing a reviewed version without the flag keeps it published (no downgrade)", async () => {
		const { io, d1 } = buildIo({
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Es war einmal." }],
			reviewedBy: "Sandmann",
		});
		const manifest = await seedAudio(io, taleManifest("de"), [1]);
		const result = await runPublish(io, manifest, options({ lang: "de" }));
		expect(result.versionStatus).toBe("published");
		expect(result.reviewedBy).toBe("Sandmann");
		const update = storyI18nUpdate(d1);
		expect(update?.params?.[0]).toBe("published");
		// The recorded review (and its date) is kept, not rewritten.
		expect(update?.sql).not.toContain("reviewed_at");
	});
});

describe("publish: book recaps reach the gate", () => {
	const recap = "Last time, Dorothy met the Scarecrow.";

	function bookFixture(withRecapInText: boolean): Fixture {
		return {
			storyType: "book",
			freeChapters: 1,
			chapters: [
				{ number: 1, text: "Chapter one text." },
				{
					number: 2,
					text: withRecapInText ? composeChapterText(2, recap, "Chapter two.") : "Chapter two.",
				},
				{ number: 3, text: composeChapterText(3, "So far, they walked.", "Chapter three.") },
			],
		};
	}

	function bookManifest(): Manifest {
		return createManifest({
			storySlug: "rig-story",
			lang: "en",
			originLang: "en",
			storyType: "book",
			chapterNumbers: [1, 2, 3],
		});
	}

	it("a three-episode book with recorded recaps publishes", async () => {
		const { io } = buildIo(bookFixture(true));
		await io.state.write(
			recapsKey("rig-story", "en"),
			JSON.stringify({ "2": recap, "3": "So far, they walked." }),
		);
		const manifest = await seedAudio(io, bookManifest(), [1, 2, 3]);
		const result = await runPublish(io, manifest, options({ reviewedBy: "Sim" }));
		expect(result.gates).toEqual([]);
		expect(result.refused).toBe(false);
		expect(result.assetRows.map((row) => row.chapterNumber)).toEqual([1, 2, 3]);
		// Book placement: chapter 1 free (public), 2 and 3 private only.
		const publicPuts = events.filter((event) => event.startsWith("put:public:"));
		expect(publicPuts).toEqual(["put:public:en/rig-story/ch1-v1.mp3"]);
	});

	it("an episode whose recap never reached the text is refused by name", async () => {
		const { io } = buildIo(bookFixture(false));
		await io.state.write(
			recapsKey("rig-story", "en"),
			JSON.stringify({ "2": recap, "3": "So far, they walked." }),
		);
		const manifest = await seedAudio(io, bookManifest(), [1, 2, 3]);
		const result = await runPublish(io, manifest, options());
		expect(result.refused).toBe(true);
		expect(result.gates).toEqual([
			expect.objectContaining({ gate: "recap", detail: expect.stringContaining("episode 2") }),
		]);
	});
});

describe("publish: QA bound to the master digest", () => {
	it("refuses when QA heard different bytes than the current master", async () => {
		const { io, d1 } = buildIo({
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Once." }],
		});
		const manifest = await seedAudio(io, taleManifest(), [1], { qaDigest: () => "old-digest" });
		const result = await runPublish(io, manifest, options());
		expect(result.refused).toBe(true);
		expect(result.gates[0]).toMatchObject({ gate: "audio-qa" });
		expect(result.gates[0].detail).toContain("does not match its current master");
		expect(d1.executed).toEqual([]);
	});

	it("refuses a QA recorded before the binding (no digest on the verdict)", async () => {
		const { io } = buildIo({
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Once." }],
		});
		const manifest = await seedAudio(io, taleManifest(), [1], { qaDigest: () => undefined });
		const result = await runPublish(io, manifest, options());
		expect(result.refused).toBe(true);
		expect(result.gates[0].gate).toBe("audio-qa");
	});
});

describe("publish: ordering, configuration, idempotency", () => {
	it("an empty revalidate token fails BEFORE any upload or D1 write", async () => {
		const { io, d1 } = buildIo(
			{ storyType: "tale", freeChapters: 1, chapters: [{ number: 1, text: "Once." }] },
			{ revalidateToken: "" },
		);
		const manifest = await seedAudio(io, taleManifest(), [1]);
		await expect(runPublish(io, manifest, options())).rejects.toThrow(/REVALIDATE_TOKEN_STAGING/);
		expect(d1.executed).toEqual([]);
		expect(events).toEqual([]);
	});

	it("uploads every object before any D1 write, then revalidates last", async () => {
		const { io } = buildIo({
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Once." }],
		});
		const manifest = await seedAudio(io, taleManifest(), [1]);
		await runPublish(io, manifest, options({ reviewedBy: "Sim" }));
		const firstD1 = events.findIndex((event) => event.startsWith("d1:"));
		const lastPut = events.map((event) => event.startsWith("put:")).lastIndexOf(true);
		expect(lastPut).toBeGreaterThanOrEqual(0);
		expect(lastPut).toBeLessThan(firstD1);
		expect(events.at(-1)).toMatch(/^revalidate:/);
		// The version flips LAST among the D1 writes (after the audio rows).
		const d1Events = events.filter((event) => event.startsWith("d1:"));
		expect(d1Events[0]).toMatch(/^d1:INSERT INTO audio_assets/);
		expect(d1Events.at(-1)).toMatch(/^d1:UPDATE stories SET/);
	});

	it("a failed revalidate leaves a re-run on the SAME version (converges)", async () => {
		const fixture: Fixture = {
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Once." }],
		};
		const { io } = buildIo(fixture);
		const manifest = await seedAudio(io, taleManifest(), [1]);
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response("{}", { status: 500 })),
		);
		await expect(runPublish(io, manifest, options())).rejects.toThrow(/revalidate failed/);
		// The D1 asset row landed: MAX(version) is now 1 — the plan wins.
		fixture.maxVersion = 1;
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(JSON.stringify({ revalidated: true, tags: [], paths: [] }), {
						status: 200,
					}),
			),
		);
		const persisted = await readManifest(io.state, "rig-story", "en");
		const result = await runPublish(io, persisted as Manifest, options());
		expect(result.assetRows[0].version).toBe(1);
	});

	it("the same master reuses its version; a new master digest takes the next version", async () => {
		const fixture: Fixture = {
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Once." }],
		};
		const { io } = buildIo(fixture);
		const manifest = await seedAudio(io, taleManifest(), [1]);
		const first = await runPublish(io, manifest, options());
		expect(first.assetRows[0]).toMatchObject({ version: 1, r2Key: "en/rig-story/ch1-v1.mp3" });
		fixture.maxVersion = 1;

		const again = await runPublish(
			io,
			(await readManifest(io.state, "rig-story", "en")) as Manifest,
			options(),
		);
		expect(again.assetRows[0].version).toBe(1);

		// Re-master (new bytes under the same fixed master key) + fresh QA.
		const remastered = await seedAudio(
			io,
			(await readManifest(io.state, "rig-story", "en")) as Manifest,
			[1],
			{ masterBytes: () => new Uint8Array([9, 9, 9]) },
		);
		const third = await runPublish(io, remastered, options());
		expect(third.assetRows[0]).toMatchObject({ version: 2, r2Key: "en/rig-story/ch1-v2.mp3" });
	});
});

describe("publish: placement and accounting", () => {
	it("a tale is always free: public object even when free_chapters is 0 (access-model)", async () => {
		const { io } = buildIo({
			storyType: "tale",
			freeChapters: 0,
			chapters: [{ number: 1, text: "Once." }],
		});
		const manifest = await seedAudio(io, taleManifest(), [1]);
		await runPublish(io, manifest, options());
		expect(events).toContain("put:public:en/rig-story/ch1-v1.mp3");
		expect(events).toContain("put:private:en/rig-story/ch1-v1.mp3");
	});

	it("dialogue mode sums the chunk costs and records the model that rendered them", async () => {
		const { io, d1 } = buildIo({
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Once." }],
		});
		const manifest = await seedAudio(io, taleManifest(), [1], { voiceMode: "dialogue" });
		await runPublish(io, manifest, options());
		const insert = d1.executed.find((s) => s.sql.startsWith("INSERT INTO audio_assets"));
		// params: [id, ci, version, key, bytes, duration, lufs, model, timings, cost, …]
		expect(insert?.params?.[7]).toBe("dialogue-model-recorded");
		// qa 100 + master 10 + chunk 1000 + bookends 3 + 4 (the stray line
		// item is NOT counted).
		expect(insert?.params?.[9]).toBe(1117);
	});

	it("line mode sums the line costs and falls back to the line model", async () => {
		const { io, d1 } = buildIo({
			storyType: "tale",
			freeChapters: 1,
			chapters: [{ number: 1, text: "Once." }],
		});
		const manifest = await seedAudio(io, taleManifest(), [1], { voiceMode: "line" });
		await runPublish(io, manifest, options());
		const insert = d1.executed.find((s) => s.sql.startsWith("INSERT INTO audio_assets"));
		expect(insert?.params?.[7]).toBe("line-model");
		expect(insert?.params?.[9]).toBe(122);
	});
});

describe("publish: bookends (add-audio-bookends)", () => {
	const tale: Fixture = {
		storyType: "tale",
		freeChapters: 1,
		chapters: [{ number: 1, text: "Once." }],
	};

	it("writes the timings with their kind (no narration-end column: the file is speech only)", async () => {
		const { io, d1 } = buildIo(tale);
		const manifest = await seedAudio(io, taleManifest(), [1]);
		const result = await runPublish(io, manifest, options());
		expect(result.refused).toBe(false);
		const insert = d1.executed.find((s) => s.sql.startsWith("INSERT INTO audio_assets"));
		expect(insert?.sql).not.toContain("narration_end_s");
		const timings = JSON.parse(String(insert?.params?.[8])) as {
			lines: Array<{ kind: string }>;
		};
		expect(timings.lines.map((entry) => entry.kind)).toEqual(["intro", "line", "outro"]);
	});

	it("refuses without a bookend approval, naming the bookends command — nothing written", async () => {
		const { io, d1 } = buildIo(tale);
		bookendsMock.lookup = (n) => ({
			ok: false,
			reason: `chapter ${n}: intro/outro not approved — run \`pnpm pipeline bookends rig-story --lang en\``,
		});
		const manifest = await seedAudio(io, taleManifest(), [1]);
		const result = await runPublish(io, manifest, options());
		expect(result.refused).toBe(true);
		expect(result.gates).toEqual([
			{ gate: "bookends", detail: expect.stringContaining("pnpm pipeline bookends") },
		]);
		expect(d1.executed).toEqual([]);
		expect(events.some((event) => event.startsWith("put:public:"))).toBe(false);
	});

	it("refuses when the approved outro changed since the master", async () => {
		const { io } = buildIo(tale);
		const manifest = await seedAudio(io, taleManifest(), [1]);
		bookendsMock.lookup = () => ({
			ok: true,
			bookends: { ...bookendsMock.approved, outro: "Sleep well. Goodnight." },
		});
		const result = await runPublish(io, manifest, options());
		expect(result.refused).toBe(true);
		expect(result.gates[0]).toMatchObject({ gate: "bookends" });
		expect(result.gates[0].detail).toContain("outro changed since the master");
	});

	it("refuses a master from before bookends (no bookends recorded)", async () => {
		const { io } = buildIo(tale);
		const manifest = await seedAudio(io, taleManifest(), [1], { legacyMaster: true });
		const result = await runPublish(io, manifest, options());
		expect(result.refused).toBe(true);
		expect(result.gates[0].detail).toContain("mastered before bookends");
	});

	it("a text-only publish (no audio yet) needs no bookends", async () => {
		const { io } = buildIo(tale);
		bookendsMock.lookup = () => ({ ok: false, reason: "not approved" });
		const manifest = structuredClone(taleManifest());
		manifest.items["source:artifact"] = {
			status: "done",
			inputHash: "src",
			attempts: 0,
			costMicrosUsd: null,
			output: null,
			error: null,
		};
		const result = await runPublish(io, manifest, options());
		expect(result.refused).toBe(false);
		expect(result.mode).toBe("text-only");
	});
});
