/**
 * GET /api/bedtime-music — the shared bedtime-music track the player loops
 * after a story (add-audio-bookends, owner decision 2026-12-02).
 *
 * Answers `{ track: { url, version } | null }`: the committed
 * `src/lib/player/bedtime-music.json` key resolved against the public audio
 * base (`PUBLIC_AUDIO_BASE_URL`). `null` hides the feature in the player.
 * The answer only changes with a deploy (a new track is a new versioned key
 * in the JSON), so browsers may cache it briefly.
 *
 * Why a route rather than a page prop: the player is rendered into ISR
 * pages, and this one seam lets the e2e suite substitute a fixture track or
 * switch the feature off per test (page.route) without test hooks in the
 * shipped code.
 */

import { getPublicAudioBaseUrl } from "@/lib/player/artwork-server";
import { type BedtimeMusicConfig, resolveBedtimeMusic } from "@/lib/player/bedtime-music";
import config from "@/lib/player/bedtime-music.json";

export async function GET(): Promise<Response> {
	const track = resolveBedtimeMusic(config as BedtimeMusicConfig, await getPublicAudioBaseUrl());
	return Response.json({ track }, { headers: { "Cache-Control": "public, max-age=300" } });
}
