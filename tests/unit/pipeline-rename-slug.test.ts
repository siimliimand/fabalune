import { describe, expect, it, vi } from "vitest";
import type { ObjectStore, PipelineIo } from "../../pipeline/context";
import { coverKeysFor, runRenameSlug } from "../../pipeline/steps/rename-slug";

const revalidateMock = vi.fn(async () => ({ tags: [], paths: [] }));
vi.mock("../../pipeline/io/revalidate", () => ({
	revalidate: (...args: unknown[]) => revalidateMock(...(args as [])),
}));

function memoryStore(keys: string[], events: string[]): ObjectStore {
	const objects = new Map(keys.map((key) => [key, new Uint8Array([1])]));
	return {
		put: async (key, body) => {
			events.push(`put:${key}`);
			objects.set(key, typeof body === "string" ? new TextEncoder().encode(body) : body);
		},
		get: async (key) => objects.get(key) as Uint8Array<ArrayBuffer>,
		getText: async () => "",
		head: async (key) =>
			objects.has(key)
				? { bytes: 1, contentType: key.endsWith(".webp") ? "image/webp" : "image/jpeg" }
				: null,
		delete: async (key) => {
			events.push(`delete:${key}`);
			objects.delete(key);
		},
		listKeys: async (prefix) => [...objects.keys()].filter((key) => key.startsWith(prefix)),
	};
}

function rig(slugs: Record<string, string>, coverKeys: string[]) {
	const events: string[] = [];
	const rows = { ...slugs };
	const io = {
		config: { resolved: { revalidateToken: "t", siteOrigin: "https://x.test" } },
		publicStore: memoryStore(coverKeys, events),
		d1: {
			rows: async (statement: { params?: unknown[] }) => {
				const slug = String(statement.params?.[1]);
				return rows[slug] ? [{ story_id: rows[slug], status: "published" }] : [];
			},
			execute: async (statement: { params?: unknown[] }) => {
				events.push("update");
				const [newSlug, , oldSlug] = statement.params as string[];
				rows[newSlug as string] = rows[oldSlug as string] as string;
				delete rows[oldSlug as string];
				return [];
			},
		},
	} as unknown as PipelineIo;
	return { io, events, rows };
}

describe("coverKeysFor", () => {
	it("matches a slug's own files and episodes, never a longer slug sharing the prefix", () => {
		const keys = [
			"covers/de/snow-white-512.webp",
			"covers/de/snow-white-og.jpg",
			"covers/de/snow-white-e03-1200.webp",
			"covers/de/snow-white-and-rose-red-512.webp",
			"covers/en/snow-white-512.webp",
		];
		expect(coverKeysFor(keys, "de", "snow-white")).toEqual([
			"covers/de/snow-white-512.webp",
			"covers/de/snow-white-og.jpg",
			"covers/de/snow-white-e03-1200.webp",
		]);
	});
});

describe("runRenameSlug", () => {
	it("copies covers, then moves the address, then purges, then deletes the old covers", async () => {
		const { io, events, rows } = rig({ cinderella: "s1" }, [
			"covers/de/cinderella-512.webp",
			"covers/de/cinderella-og.jpg",
		]);
		const result = await runRenameSlug(io, {
			lang: "de",
			oldSlug: "cinderella",
			newSlug: "aschenputtel",
		});
		expect(result.copiedCovers).toEqual([
			"covers/de/aschenputtel-512.webp",
			"covers/de/aschenputtel-og.jpg",
		]);
		expect(events).toEqual([
			"put:covers/de/aschenputtel-512.webp",
			"put:covers/de/aschenputtel-og.jpg",
			"update",
			"delete:covers/de/cinderella-512.webp",
			"delete:covers/de/cinderella-og.jpg",
		]);
		expect(rows).toEqual({ aschenputtel: "s1" });
		expect(revalidateMock).toHaveBeenCalledTimes(1);
	});

	it("writes nothing on a dry run", async () => {
		const { io, events } = rig({ cinderella: "s1" }, ["covers/de/cinderella-512.webp"]);
		await runRenameSlug(io, {
			lang: "de",
			oldSlug: "cinderella",
			newSlug: "aschenputtel",
			dryRun: true,
		});
		expect(events).toEqual([]);
	});

	it("refuses a slug another story already uses and an unknown version", async () => {
		const { io } = rig({ cinderella: "s1", aschenputtel: "s2" }, []);
		await expect(
			runRenameSlug(io, { lang: "de", oldSlug: "cinderella", newSlug: "aschenputtel" }),
		).rejects.toThrow(/already used/);
		await expect(
			runRenameSlug(io, { lang: "de", oldSlug: "nope", newSlug: "other" }),
		).rejects.toThrow(/no de version/);
	});

	it("is idempotent once renamed", async () => {
		const { io } = rig({ aschenputtel: "s1" }, []);
		const result = await runRenameSlug(io, {
			lang: "de",
			oldSlug: "cinderella",
			newSlug: "aschenputtel",
		});
		expect(result.alreadyRenamed).toBe(true);
	});
});
