import { describe, expect, it } from "vitest";
import { isAllowedEmail } from "../../src/lib/auth/allowlist";

// Pure function: no mocking needed. Covers the behaviours the auth gates rely
// on — the launch posture (open while unconfigured), the restricted posture
// (configured list), case-insensitive matching and refusal edges
// (launch-free-mvp task 2.1).
describe("isAllowedEmail", () => {
	const list = "e2e@example.com,dev@example.com";

	it("accepts an allowlisted address", () => {
		expect(isAllowedEmail("e2e@example.com", list)).toBe(true);
		expect(isAllowedEmail("dev@example.com", list)).toBe(true);
	});

	it("refuses a non-allowlisted address while the list is configured", () => {
		expect(isAllowedEmail("stranger@example.com", list)).toBe(false);
	});

	it("matches case-insensitively with the list uppercased", () => {
		expect(isAllowedEmail("e2e@example.com", "E2E@EXAMPLE.COM,DEV@EXAMPLE.COM")).toBe(true);
	});

	it("matches case-insensitively with the email uppercased", () => {
		expect(isAllowedEmail("E2E@EXAMPLE.COM", list)).toBe(true);
	});

	it("matches mixed-case addresses against mixed-case lists", () => {
		expect(isAllowedEmail("Dev@Example.Com", "E2E@Example.Com, Dev@Example.Com")).toBe(true);
	});

	it("trims whitespace around list entries", () => {
		expect(isAllowedEmail("e2e@example.com", "  dev@example.com ,  e2e@example.com  ")).toBe(true);
	});

	it("trims whitespace around the address", () => {
		expect(isAllowedEmail("  e2e@example.com\t", list)).toBe(true);
	});

	it("matches across multiple entries", () => {
		expect(isAllowedEmail("e2e@example.com", "a@one.test,e2e@example.com,b@two.test")).toBe(true);
		expect(isAllowedEmail("a@one.test", "a@one.test,e2e@example.com,b@two.test")).toBe(true);
	});

	it("OPENS when the list is undefined — the launch posture (open sign-in at launch)", () => {
		// The fail-safe default inverted at launch (design decision 2): with
		// no allowlist secret configured — and ONLY then — every address may
		// sign in. Staging/production keep their secrets until the launch
		// deploy removes production's.
		expect(isAllowedEmail("stranger@example.com", undefined)).toBe(true);
	});

	it("OPENS when the list is empty or whitespace — unconfigured is unconfigured", () => {
		expect(isAllowedEmail("stranger@example.com", "")).toBe(true);
		expect(isAllowedEmail("stranger@example.com", "   ")).toBe(true);
	});

	it("still refuses an empty address in the open posture (not an address at all)", () => {
		expect(isAllowedEmail("", undefined)).toBe(false);
		expect(isAllowedEmail("   ", undefined)).toBe(false);
	});

	it("refuses an empty address while configured", () => {
		expect(isAllowedEmail("", list)).toBe(false);
	});

	it("refuses partial and extended matches", () => {
		expect(isAllowedEmail("e2e@example.com.evil.test", list)).toBe(false);
		expect(isAllowedEmail("xdev@example.com", list)).toBe(false);
		expect(isAllowedEmail("e2e@example.comx", list)).toBe(false);
	});
});
