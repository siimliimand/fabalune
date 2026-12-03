/**
 * Whether the browser honours `audio.volume` writes (add-audio-player design
 * decision 2) — pure, no browser globals, so the unit tests pin it.
 *
 * iOS ignores the write: the property reads back 1. Only there does the
 * player route the element through a Web Audio GainNode for its fades.
 * Everywhere else the element stays a plain `<audio>`: Android Chrome treats
 * a plain media element as ordinary media playback (media notification,
 * background protection), which a Web Audio route may weaken — the owner's
 * phone closed the installed app mid-music (2026-12-03).
 *
 * The probe is a throwaway element, never the player's own, so the test
 * cannot disturb playback.
 */

/** The slice of an `HTMLMediaElement` the probe touches. */
export type VolumeProbe = { volume: number };

const PROBE_VOLUME = 0.5;

/** True when a volume write sticks; a throwing write counts as ignored. */
export function volumeIsSettable(probe: VolumeProbe): boolean {
	try {
		probe.volume = PROBE_VOLUME;
		return Math.abs(probe.volume - PROBE_VOLUME) < 0.01;
	} catch {
		return false;
	}
}
