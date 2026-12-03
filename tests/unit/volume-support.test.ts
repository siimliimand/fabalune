import { describe, expect, it } from "vitest";
import { volumeIsSettable } from "../../src/lib/player/volume-support";

describe("volumeIsSettable (add-audio-player decision 2)", () => {
	it("is true where a volume write sticks (Android, desktop)", () => {
		expect(volumeIsSettable({ volume: 1 })).toBe(true);
	});

	it("is false where the write is ignored (iOS reads back 1)", () => {
		const iosLike = {
			get volume() {
				return 1;
			},
			set volume(_value: number) {
				// ignored, as on iOS
			},
		};
		expect(volumeIsSettable(iosLike)).toBe(false);
	});

	it("is false when the write throws", () => {
		const throwing = {
			get volume() {
				return 1;
			},
			set volume(_value: number) {
				throw new Error("not allowed");
			},
		};
		expect(volumeIsSettable(throwing)).toBe(false);
	});
});
