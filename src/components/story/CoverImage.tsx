/**
 * The published story/episode cover (add-story-covers 5.2/5.2a, design
 * decision 9): a plain server-rendered `<img>` of the 1200 WebP with a 512/768/1200 `srcset` (phones fetch the 768, not the 1200) — `next/image`
 * stays unused (implementation-plan §7.10). The cover sits above the fold, so
 * it loads eagerly at high priority; the explicit width/height reserve the
 * square and prevent layout shift. The cover always fills the reading
 * column (owner decision 2026-12-02: full column width on large screens,
 * even when the player then sits below the fold). Callers render nothing
 * when no cover is published, so there is never a broken image.
 */
/** The cover fills the reading column: full viewport width up to the column's maximum. */
const COVER_SIZES_ATTR = "(min-width: 768px) 672px, 100vw";

export function CoverImage({ src, srcSet, alt }: { src: string; srcSet?: string; alt: string }) {
	return (
		// biome-ignore lint/performance/noImgElement: design decision 9 — plain <img>, no next/image.
		<img
			src={src}
			srcSet={srcSet}
			sizes={srcSet ? COVER_SIZES_ATTR : undefined}
			alt={alt}
			width={1200}
			height={1200}
			loading="eager"
			fetchPriority="high"
			decoding="async"
			data-testid="story-cover"
			className="mt-4 aspect-square h-auto w-full rounded-lg border border-neutral-200"
		/>
	);
}
