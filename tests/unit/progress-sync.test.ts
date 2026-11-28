import { describe, expect, it, vi } from "vitest";
import {
	loadServerProgress,
	PROGRESS_SAVE_THROTTLE_MS,
	parseServerProgress,
	pickResumePosition,
	saveServerProgress,
	sendProgressBeacon,
	serverPositionResumes,
} from "../../src/lib/player/progress-sync";
import { END_GUARD_S, MIN_RESUME_POSITION_S } from "../../src/lib/player/resume";

const NOW = 1_800_000_000_000;

describe("parseServerProgress", () => {
	it("accepts a well-shaped row", () => {
		expect(parseServerProgress({ positionS: 42, updatedAt: NOW })).toEqual({
			positionS: 42,
			updatedAt: NOW,
		});
	});

	it("rejects corrupt payloads of every flavour, never throwing", () => {
		const payloads = [
			null,
			undefined,
			"row",
			42,
			{},
			{ positionS: "42", updatedAt: NOW },
			{ positionS: -1, updatedAt: NOW },
			{ positionS: 86_401, updatedAt: NOW },
			{ positionS: Number.POSITIVE_INFINITY, updatedAt: NOW },
			{ positionS: Number.NaN, updatedAt: NOW },
			{ positionS: 42, updatedAt: "now" },
			{ positionS: 42, updatedAt: -5 },
			{ positionS: 42, updatedAt: 4_200_000_000_000_000 },
		];
		for (const payload of payloads) {
			expect(parseServerProgress(payload)).toBeNull();
		}
	});
});

describe("pickResumePosition", () => {
	const local = { positionSec: 100, updatedAt: NOW };
	const server = { positionS: 200, updatedAt: NOW + 1000 };

	it("prefers the newer server position", () => {
		expect(pickResumePosition(local, server)).toEqual({ positionSec: 200, updatedAt: NOW + 1000 });
	});

	it("keeps the newer device-local position", () => {
		const staleServer = { positionS: 200, updatedAt: NOW - 1000 };
		expect(pickResumePosition(local, staleServer)).toEqual(local);
	});

	it("falls back to the device-local position when the server has none (anonymous, first device)", () => {
		expect(pickResumePosition(local, null)).toEqual(local);
	});

	it("adopts the server position when the device has none (a new device)", () => {
		expect(pickResumePosition(null, server)).toEqual({ positionSec: 200, updatedAt: NOW + 1000 });
	});

	it("returns null when neither side has a position", () => {
		expect(pickResumePosition(null, null)).toBeNull();
	});

	it("keeps the local value on an exact tie (no needless jump)", () => {
		const sameStamp = { positionS: 200, updatedAt: NOW };
		expect(pickResumePosition(local, sameStamp)).toEqual(local);
	});
});

describe("serverPositionResumes (the existing eligibility constants)", () => {
	it("refuses positions closer than the minimum to the start", () => {
		expect(
			serverPositionResumes({ positionS: MIN_RESUME_POSITION_S - 1, updatedAt: NOW }, 600),
		).toBe(false);
		expect(serverPositionResumes({ positionS: MIN_RESUME_POSITION_S, updatedAt: NOW }, 600)).toBe(
			true,
		);
	});

	it("refuses tail positions within the end guard (a stored near-completion never jumps back)", () => {
		expect(serverPositionResumes({ positionS: 600 - END_GUARD_S + 1, updatedAt: NOW }, 600)).toBe(
			false,
		);
		expect(serverPositionResumes({ positionS: 600 - END_GUARD_S, updatedAt: NOW }, 600)).toBe(true);
	});
});

describe("loadServerProgress", () => {
	it("returns the parsed row and signedIn on 200", async () => {
		const fetchImpl = vi.fn(
			async () => new Response(JSON.stringify({ positionS: 30, updatedAt: NOW }), { status: 200 }),
		);
		expect(await loadServerProgress("ci-1", { fetchImpl })).toEqual({
			server: { positionS: 30, updatedAt: NOW },
			signedIn: true,
		});
		const [url] = fetchImpl.mock.calls[0] as unknown as [string];
		expect(url).toBe("/api/progress?chapter=ci-1");
	});

	it("reports signed-in with no position on 404 (no row yet)", async () => {
		const fetchImpl = vi.fn(async () => new Response(null, { status: 404 }));
		expect(await loadServerProgress("ci-1", { fetchImpl })).toEqual({
			server: null,
			signedIn: true,
		});
	});

	it("reports anonymous on 401 — the device-local fallback, no save POSTs", async () => {
		const fetchImpl = vi.fn(async () => new Response(null, { status: 401 }));
		expect(await loadServerProgress("ci-1", { fetchImpl })).toEqual({
			server: null,
			signedIn: false,
		});
	});

	it("treats corrupt bodies and network errors as no server position", async () => {
		expect(
			await loadServerProgress("ci-1", {
				fetchImpl: async () => new Response("<html>", { status: 200 }),
			}),
		).toEqual({ server: null, signedIn: true });
		expect(
			await loadServerProgress("ci-1", {
				fetchImpl: async () => new Response(null, { status: 503 }),
			}),
		).toEqual({ server: null, signedIn: false });
		const offline = vi.fn(async () => {
			throw new Error("offline");
		});
		expect(await loadServerProgress("ci-1", { fetchImpl: offline })).toEqual({
			server: null,
			signedIn: false,
		});
	});
});

describe("saveServerProgress", () => {
	it("posts the rounded position and reports success", async () => {
		const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
		expect(await saveServerProgress("ci-1", 42.7, { fetchImpl })).toBe(true);
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe("/api/progress");
		expect(init.method).toBe("POST");
		expect(JSON.parse(init.body as string)).toEqual({ chapterI18nId: "ci-1", positionSec: 43 });
	});

	it("reports failure on 401 and on network errors (swallowed, never thrown)", async () => {
		expect(
			await saveServerProgress("ci-1", 42, {
				fetchImpl: async () => new Response(null, { status: 401 }),
			}),
		).toBe(false);
		const offline = vi.fn(async () => {
			throw new Error("offline");
		});
		expect(await saveServerProgress("ci-1", 42, { fetchImpl: offline })).toBe(false);
	});
});

describe("sendProgressBeacon", () => {
	it("sends the same body via sendBeacon when available", () => {
		const beacon = vi.fn();
		const original = globalThis.navigator;
		Object.defineProperty(globalThis, "navigator", {
			value: { sendBeacon: beacon },
			configurable: true,
		});
		try {
			sendProgressBeacon("ci-1", 42.4);
		} finally {
			Object.defineProperty(globalThis, "navigator", {
				value: original,
				configurable: true,
			});
		}
		expect(beacon).toHaveBeenCalledTimes(1);
		const [url, blob] = beacon.mock.calls[0] as [string, Blob];
		expect(url).toBe("/api/progress");
		expect(blob.type).toBe("application/json");
	});

	it("is a silent no-op without sendBeacon", () => {
		const original = globalThis.navigator;
		Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
		try {
			expect(() => sendProgressBeacon("ci-1", 42)).not.toThrow();
		} finally {
			Object.defineProperty(globalThis, "navigator", { value: original, configurable: true });
		}
	});
});

describe("PROGRESS_SAVE_THROTTLE_MS", () => {
	it("matches the device-local store's save cadence", () => {
		expect(PROGRESS_SAVE_THROTTLE_MS).toBe(5000);
	});
});
