import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { extractBearerToken, parseRevalidateBody, tokensMatch } from "../../src/lib/revalidate";

// Pure functions only: no mocking needed. Web Crypto (crypto.subtle) is a
// Node ≥ 15 global, so tokensMatch runs unmodified in the node project.
describe("tokensMatch", () => {
	it("accepts the correct token", async () => {
		await expect(tokensMatch("s3cret", "s3cret")).resolves.toBe(true);
	});

	it("rejects a wrong token", async () => {
		await expect(tokensMatch("wrong", "s3cret")).resolves.toBe(false);
	});

	it("rejects a token that only extends the expected one", async () => {
		await expect(tokensMatch("s3cret-plus", "s3cret")).resolves.toBe(false);
	});

	it("rejects when no token is configured (undefined)", async () => {
		await expect(tokensMatch("anything", undefined)).resolves.toBe(false);
	});

	it("rejects when the expected token is empty", async () => {
		await expect(tokensMatch("", "")).resolves.toBe(false);
		await expect(tokensMatch("non-empty", "")).resolves.toBe(false);
	});

	it("rejects an empty provided token against a configured one", async () => {
		await expect(tokensMatch("", "s3cret")).resolves.toBe(false);
	});
});

describe("extractBearerToken", () => {
	it("extracts the token from a valid header", () => {
		expect(extractBearerToken("Bearer abc123")).toBe("abc123");
	});

	it("returns empty string for a missing header", () => {
		expect(extractBearerToken(null)).toBe("");
	});

	it("returns empty string for an empty header", () => {
		expect(extractBearerToken("")).toBe("");
	});

	it("is case-insensitive on the scheme", () => {
		expect(extractBearerToken("bearer abc123")).toBe("abc123");
		expect(extractBearerToken("BEARER abc123")).toBe("abc123");
		expect(extractBearerToken("bEaReR abc123")).toBe("abc123");
	});

	it("returns empty string for a non-bearer scheme", () => {
		expect(extractBearerToken("Basic abc123")).toBe("");
	});

	it("returns empty string when the token is missing", () => {
		expect(extractBearerToken("Bearer")).toBe("");
		expect(extractBearerToken("Bearer ")).toBe("");
	});
});

describe("parseRevalidateBody", () => {
	it("accepts tags and paths together", () => {
		expect(parseRevalidateBody({ tags: ["story:1"], paths: ["/en/stories/1"] })).toEqual({
			tags: ["story:1"],
			paths: ["/en/stories/1"],
		});
	});

	it("accepts only tags and defaults paths to an empty array", () => {
		expect(parseRevalidateBody({ tags: ["lang:en"] })).toEqual({ tags: ["lang:en"], paths: [] });
	});

	it("accepts only paths and defaults tags to an empty array", () => {
		expect(parseRevalidateBody({ paths: ["/"] })).toEqual({ tags: [], paths: ["/"] });
	});

	it("rejects a body with neither tags nor paths", () => {
		expect(() => parseRevalidateBody({})).toThrow(ZodError);
		expect(() => parseRevalidateBody({ tags: [], paths: [] })).toThrow(ZodError);
	});

	it("rejects wrong types", () => {
		expect(() => parseRevalidateBody({ tags: "story:1" })).toThrow(ZodError);
		expect(() => parseRevalidateBody({ paths: [1] })).toThrow(ZodError);
		expect(() => parseRevalidateBody("nope")).toThrow(ZodError);
	});

	it("rejects a tag longer than 256 characters", () => {
		expect(() => parseRevalidateBody({ tags: ["a".repeat(257)] })).toThrow(ZodError);
		expect(parseRevalidateBody({ tags: ["a".repeat(256)] })).toEqual({
			tags: ["a".repeat(256)],
			paths: [],
		});
	});

	it("rejects an empty tag or path string", () => {
		expect(() => parseRevalidateBody({ tags: [""] })).toThrow(ZodError);
		expect(() => parseRevalidateBody({ paths: [""] })).toThrow(ZodError);
	});

	it("rejects more than 100 items", () => {
		expect(() =>
			parseRevalidateBody({ tags: Array.from({ length: 101 }, (_, i) => `t${i}`) }),
		).toThrow(ZodError);
	});

	it("rejects unknown extra keys (strict object)", () => {
		expect(() => parseRevalidateBody({ tags: ["t"], paths: ["/"], extra: true })).toThrow(ZodError);
	});

	it("accepts an optional boolean expire flag", () => {
		expect(parseRevalidateBody({ tags: ["t"], expire: true }).expire).toBe(true);
		expect(parseRevalidateBody({ tags: ["t"] }).expire).toBeUndefined();
		expect(() => parseRevalidateBody({ tags: ["t"], expire: "yes" })).toThrow(ZodError);
	});
});
