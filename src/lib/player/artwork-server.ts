import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * The public audio base URL as an async server-side read (add-audio-player
 * task 2.5, design decision 6). Pages call this OUTSIDE their unstable_cache
 * wrappers and hand the result to {@link coverUrl} as a prop — the same
 * provisioning the stream route reads (`PUBLIC_AUDIO_BASE_URL`, set in
 * .dev.vars locally and as a secret per environment). A separate module from
 * the pure `artwork.ts` so unit tests and any client bundle never pull the
 * OpenNext runtime in.
 *
 * Valid in ISR contexts via `getCloudflareContext({ async: true })` — the
 * same contract as `getDbAsync` (src/db/client.ts).
 */
export async function getPublicAudioBaseUrl(): Promise<string | null> {
	const { env } = await getCloudflareContext({ async: true });
	const base = (env as Cloudflare.Env & { PUBLIC_AUDIO_BASE_URL?: string }).PUBLIC_AUDIO_BASE_URL;
	return base ?? null;
}
