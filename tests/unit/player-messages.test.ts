import { describe, expect, it } from "vitest";
import messages from "../../src/messages/en.json";

/**
 * page-strings.ts hands the sleep-timer message to the Player RAW (t.raw)
 * and the client fills {minutes} in via .replace (Player.tsx). This pins the
 * contract: the message must be exactly that template. A renamed placeholder
 * or a "helpfully" pre-formatted string breaks the sleep menu — the raw
 * fetch would render the placeholder literally or the substitution would
 * silently no-op.
 */
describe("player message contract", () => {
	it("sleepMinutes is the raw {minutes} template the Player substitutes", () => {
		expect(messages.player.sleepMinutes).toBe("{minutes} min");
	});

	it("every sleep placeholder in the template is exactly {minutes}", () => {
		const placeholders = messages.player.sleepMinutes.match(/\{[^}]+\}/g) ?? [];
		expect(placeholders).toEqual(["{minutes}"]);
	});
});
