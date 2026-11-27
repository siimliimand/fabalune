import { getTranslations } from "next-intl/server";

/**
 * The minimal audio element (design decision 6): native controls,
 * `preload="none"` (the player spec's "text first" rule — bytes flow only
 * when the listener presses play), served through `/api/stream/<assetId>`,
 * which authorizes every request (free 302 → public bucket, paid 401/403
 * without entitlement). Rendered only when a `ready` asset exists — the page
 * decides. The full player of site plan §6.4 replaces this in
 * `add-audio-player`.
 */
export async function Player({ assetId, label }: { assetId: string; label: string }) {
	const t = await getTranslations("player");
	return (
		<figure className="my-3">
			{/* biome-ignore lint/a11y/useMediaCaption: narration audio has no caption track yet — the editorial-format change owns transcripts/captions; the fallback text and the AI-narration note stay visible. */}
			<audio controls preload="none" src={`/api/stream/${assetId}`} aria-label={label}>
				{t("fallback")}
			</audio>
			<figcaption className="mt-1 text-xs text-neutral-500">{t("narrationNote")}</figcaption>
		</figure>
	);
}
