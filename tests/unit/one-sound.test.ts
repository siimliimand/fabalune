import { afterEach, describe, expect, it, vi } from "vitest";
import {
	announcePlayback,
	onOtherPlayback,
	PLAY_EVENT,
	setPlayEventTargetForTests,
} from "../../src/lib/player/one-sound";

// One sound at a time (add-voice-sample task 4.2, design decision 3): the
// page-level fabaluna:play contract. The unit project runs in plain node,
// so the tests point the module at a bare EventTarget via the test-only
// seam — production defaults to `window`.

// Node < 19 has no global CustomEvent; shim the same shape the browser
// provides (type + detail) so the module's dispatch works anywhere.
if (typeof globalThis.CustomEvent === "undefined") {
	class CustomEventShim extends Event {
		detail: unknown;
		constructor(type: string, params?: { detail?: unknown }) {
			super(type);
			this.detail = params?.detail;
		}
	}
	(globalThis as { CustomEvent?: unknown }).CustomEvent = CustomEventShim;
}

describe("one sound at a time (fabaluna:play)", () => {
	afterEach(() => {
		setPlayEventTargetForTests(null);
	});

	it("announces the source as the event's detail", () => {
		const target = new EventTarget();
		setPlayEventTargetForTests(target);
		const seen: Array<{ source?: string }> = [];
		target.addEventListener(PLAY_EVENT, (event) => {
			seen.push((event as CustomEvent<{ source: string }>).detail);
		});
		announcePlayback("sample");
		expect(seen).toEqual([{ source: "sample" }]);
	});

	it("an OTHER source's event fires the pause callback", () => {
		const target = new EventTarget();
		setPlayEventTargetForTests(target);
		const pause = vi.fn();
		onOtherPlayback("episode", pause);
		announcePlayback("sample");
		expect(pause).toHaveBeenCalledTimes(1);
	});

	it("its OWN source's event does not fire the pause callback", () => {
		const target = new EventTarget();
		setPlayEventTargetForTests(target);
		const pause = vi.fn();
		onOtherPlayback("sample", pause);
		announcePlayback("sample");
		expect(pause).not.toHaveBeenCalled();
	});

	it("cleanup detaches the listener", () => {
		const target = new EventTarget();
		setPlayEventTargetForTests(target);
		const pause = vi.fn();
		const cleanup = onOtherPlayback("episode", pause);
		cleanup();
		announcePlayback("sample");
		expect(pause).not.toHaveBeenCalled();
	});
});
