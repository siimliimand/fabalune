/**
 * Minimal markdown rendering: the text columns carry plain paragraphs, so the
 * split is on blank lines — the same rule the spike page used. No markdown
 * dependency until the editorial-format change needs one (design decision 6).
 */
export function Paragraphs({ md }: { md: string }) {
	const paragraphs = md
		.split(/\n{2,}/)
		.map((paragraph) => paragraph.trim())
		.filter(Boolean);
	return (
		<>
			{paragraphs.map((paragraph, index) => (
				// Index keys: the list is static per render, and text keys would
				// collide on a repeated refrain ("Run, run, as fast as you can").
				// biome-ignore lint/suspicious/noArrayIndexKey: static, never reordered
				<p key={index}>{paragraph}</p>
			))}
		</>
	);
}
