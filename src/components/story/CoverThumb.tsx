/**
 * A story's cover in a listing (add-story-covers decision 11): the 512 WebP
 * when a cover is published, otherwise a placeholder tile of the same square
 * size so the grid stays even and no image request is made. Plain markup
 * with no hooks, so the server StoryCard and the client catalog browser
 * share it.
 *
 * The card title links to the story and its link area is stretched over the
 * whole card (the card is `relative`, the link has an `after:inset-0`
 * overlay), so a tap on the cover opens the story without a second link. The placeholder repeats the title visually only (aria-hidden),
 * so screen readers do not hear the title twice.
 *
 * The placeholder follows the Cover Rule (DESIGN.md): a flat, borderless
 * neutral tile (a bordered one reads as a card inside the card), the title in the system face and ink — no gradient, serif
 * face or text shadow — so its contrast is the plain text pair (>= 4.5:1) in
 * daylight and, through the bedtime remap, at night.
 */
export function CoverThumb({
	src,
	alt,
	title,
	eager = false,
	className = "",
}: {
	src: string | null;
	alt: string;
	title: string;
	/** Above-the-fold covers (tonight's story) load eagerly; cards lazily. */
	eager?: boolean;
	className?: string;
}) {
	if (!src) {
		return (
			<div
				aria-hidden="true"
				data-testid="cover-placeholder"
				className={`flex aspect-square w-full items-center justify-center rounded-md bg-neutral-200 p-4 ${className}`}
			>
				<span className="line-clamp-3 text-center text-lg font-semibold text-neutral-700">
					{title}
				</span>
			</div>
		);
	}
	return (
		// biome-ignore lint/performance/noImgElement: design decision 9 — plain <img>, no next/image.
		<img
			src={src}
			alt={alt}
			width={512}
			height={512}
			loading={eager ? "eager" : "lazy"}
			fetchPriority={eager ? "high" : "auto"}
			decoding="async"
			data-testid="cover-thumb"
			className={`aspect-square h-auto w-full rounded-md ${className}`}
		/>
	);
}
