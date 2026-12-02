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
				className={`flex aspect-square w-full items-center justify-center rounded-md bg-gradient-to-br from-[#C9A15B] via-[#A9A27A] to-[#8FA58A] p-4 ${className}`}
			>
				<span className="line-clamp-3 text-center font-serif text-lg font-semibold text-[#fbf3e4] [text-shadow:0_1px_2px_rgb(43_29_20/0.5)]">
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
