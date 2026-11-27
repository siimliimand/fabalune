import { getCloudflareContext } from "@opennextjs/cloudflare";

import { coverOgPath, coverOgUrl } from "./artwork";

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

/**
 * The story's Open Graph cover URL, or null when there is nothing to show:
 * the convention URL only when the public audio base is configured AND the
 * cover object actually exists in the public bucket (add-seo-base task 2.1,
 * design decision 6). The existence check is what makes the "No cover
 * produced yet" scenario real — a configured-but-empty covers/ tree must
 * fall back to the site's default card, not emit a 404 image into link
 * previews (the lock-screen artwork skips this check: a missing file is
 * ignored by the browser, but an og:image 404 is externally visible).
 *
 * The caller is the page's generateMetadata (per ISR render); the head
 * costs one R2 round trip per render, well inside budget.
 */
export async function resolveCoverOgUrl(lang: string, slug: string): Promise<string | null> {
	const { env } = await getCloudflareContext({ async: true });
	const cfEnv = env as Cloudflare.Env & { PUBLIC_AUDIO_BASE_URL?: string };
	const url = coverOgUrl(cfEnv.PUBLIC_AUDIO_BASE_URL, lang, slug);
	if (!url) {
		return null;
	}
	try {
		const object = await env.PUBLIC_BUCKET.head(coverOgPath(lang, slug));
		return object ? url : null;
	} catch {
		// Bucket trouble must not break the page's metadata: fall back to
		// the default card (the same failure mode as a missing cover).
		return null;
	}
}
