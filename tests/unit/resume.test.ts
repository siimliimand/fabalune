import { describe, expect, it } from "vitest";
import {
	clearPosition,
	END_GUARD_S,
	type KeyValueStorage,
	loadPosition,
	MIN_RESUME_POSITION_S,
	resumeKey,
	SAVE_THROTTLE_MS,
	safeStorage,
	savePosition,
	shouldResume,
} from "../../src/lib/player/resume";

/** An in-memory Storage stand-in (the module takes storage as a parameter). */
function fakeStorage(): KeyValueStorage {
	const map = new Map<string, string>();
	return {
		getItem: (key) => map.get(key) ?? null,
		setItem: (key, value) => {
			map.set(key, value);
		},
		removeItem: (key) => {
			map.delete(key);
		},
	};
}

describe("resumeKey (task 1.2)", () => {
	it("namespaces positions per chapter id", () => {
		expect(resumeKey("ch1")).toBe("fab:pos:ch1");
	});
});

describe("save/load round trip (task 1.2)", () => {
	it("stores and reads a position", () => {
		const storage = fakeStorage();
		savePosition(storage, "ch1", 42, 1000);
		expect(loadPosition(storage, "ch1")).toEqual({ positionSec: 42, updatedAt: 1000 });
	});

	it("returns null when nothing is stored", () => {
		expect(loadPosition(fakeStorage(), "ch1")).toBeNull();
	});

	it("treats corrupt records like a missing one instead of throwing", () => {
		const storage = fakeStorage();
		storage.setItem(resumeKey("ch1"), "not json");
		expect(loadPosition(storage, "ch1")).toBeNull();
		storage.setItem(resumeKey("ch1"), JSON.stringify({ positionSec: "x", updatedAt: 1 }));
		expect(loadPosition(storage, "ch1")).toBeNull();
	});
});

describe("throttled saves (task 1.2)", () => {
	it("skips a background save inside the throttle window", () => {
		const storage = fakeStorage();
		savePosition(storage, "ch1", 10, 1000);
		savePosition(storage, "ch1", 14, 1000 + SAVE_THROTTLE_MS - 1);
		expect(loadPosition(storage, "ch1")?.positionSec).toBe(10);
	});

	it("writes again once the throttle window has passed", () => {
		const storage = fakeStorage();
		savePosition(storage, "ch1", 10, 1000);
		savePosition(storage, "ch1", 14, 1000 + SAVE_THROTTLE_MS);
		expect(loadPosition(storage, "ch1")?.positionSec).toBe(14);
	});

	it("force skips the throttle (pause and pagehide must land)", () => {
		const storage = fakeStorage();
		savePosition(storage, "ch1", 10, 1000);
		savePosition(storage, "ch1", 12, 1000 + 1, { force: true });
		expect(loadPosition(storage, "ch1")?.positionSec).toBe(12);
	});
});

describe("clearPosition (task 1.2, 'cleared on completion')", () => {
	it("forgets the chapter", () => {
		const storage = fakeStorage();
		savePosition(storage, "ch1", 10, 1000);
		clearPosition(storage, "ch1");
		expect(loadPosition(storage, "ch1")).toBeNull();
	});
});

describe("shouldResume (task 1.2, eligibility rules)", () => {
	const DURATION = 600;

	it("resumes a position meaningfully into the episode and away from the end", () => {
		expect(shouldResume(MIN_RESUME_POSITION_S, DURATION)).toBe(true);
		expect(shouldResume(300, DURATION)).toBe(true);
	});

	it("does not resume near the very start", () => {
		expect(shouldResume(0, DURATION)).toBe(false);
		expect(shouldResume(MIN_RESUME_POSITION_S - 1, DURATION)).toBe(false);
	});

	it("does not resume at the tail (the listener finished, or nearly did)", () => {
		expect(shouldResume(DURATION - END_GUARD_S + 1, DURATION)).toBe(false);
		expect(shouldResume(DURATION, DURATION)).toBe(false);
	});

	it("treats touching distances as eligible (exactly 15 s before the end)", () => {
		expect(shouldResume(DURATION - END_GUARD_S, DURATION)).toBe(true);
	});
});

describe("storage failures never throw (harden-review-findings 3.4)", () => {
	/** A storage whose every call throws, like blocked site data / full quota. */
	const throwing: KeyValueStorage = {
		getItem: () => {
			throw new DOMException("blocked", "SecurityError");
		},
		setItem: () => {
			throw new DOMException("full", "QuotaExceededError");
		},
		removeItem: () => {
			throw new DOMException("blocked", "SecurityError");
		},
	};

	it("treats a throwing storage as empty", () => {
		expect(loadPosition(throwing, "ch1")).toBeNull();
		expect(() => savePosition(throwing, "ch1", 42, 1000)).not.toThrow();
		expect(() => savePosition(throwing, "ch1", 42, 1000, { force: true })).not.toThrow();
		expect(() => clearPosition(throwing, "ch1")).not.toThrow();
	});

	it("accepts an unavailable (null) storage", () => {
		expect(loadPosition(null, "ch1")).toBeNull();
		expect(() => savePosition(null, "ch1", 42, 1000, { force: true })).not.toThrow();
		expect(() => clearPosition(null, "ch1")).not.toThrow();
	});

	it("safeStorage returns null when the accessor itself throws", () => {
		expect(
			safeStorage(() => {
				throw new DOMException("blocked", "SecurityError");
			}),
		).toBeNull();
		const storage = fakeStorage();
		expect(safeStorage(() => storage)).toBe(storage);
		expect(safeStorage(() => undefined)).toBeNull();
	});
});
