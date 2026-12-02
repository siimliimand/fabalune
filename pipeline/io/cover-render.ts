// Cover rendering (add-story-covers design decisions 6 and 9): the square
// master → every published size, and the in-code title for the fallback
// path. sharp encodes; resvg draws text from a BUNDLED font file
// (pipeline/assets/fonts, OFL) so the result never depends on the laptop's
// system fonts.

import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";
import { AUTHOR_LINE, type CoverText } from "../../src/lib/pipeline/cover";
import { COVER_SIZES, type CoverSize } from "../../src/lib/player/artwork";

const FONT_FILE = join(import.meta.dirname, "..", "assets", "fonts", "Lora-Bold.ttf");
const FONT_FAMILY = "Lora";

/** Normalize a generated image to a square PNG master (crop to center if needed). */
export async function toSquareMaster(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
	const image = sharp(bytes);
	const meta = await image.metadata();
	const side = Math.min(meta.width ?? 0, meta.height ?? 0);
	if (!side) {
		throw new Error("cover master has no dimensions");
	}
	const out = await image
		.resize(side, side, { fit: "cover", position: "centre" })
		.png({ compressionLevel: 9 })
		.toBuffer();
	return new Uint8Array(out);
}

/** Encode the published files from a square master. */
export async function encodeCoverSizes(
	master: Uint8Array,
): Promise<Record<CoverSize, Uint8Array<ArrayBuffer>>> {
	const square = async (size: number) => sharp(master).resize(size, size, { kernel: "lanczos3" });
	const s512 = await (await square(512)).webp({ quality: 82 }).toBuffer();
	const s768 = await (await square(768)).webp({ quality: 82 }).toBuffer();
	const s1200 = await (await square(1200)).webp({ quality: 84 }).toBuffer();
	const s1400 = await (await square(1400)).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
	const og = await encodeOgFrame(master);
	return {
		"512": new Uint8Array(s512),
		"768": new Uint8Array(s768),
		"1200": new Uint8Array(s1200),
		"1400": new Uint8Array(s1400),
		og: new Uint8Array(og),
	};
}

/**
 * The 1200×630 large-card frame: the WHOLE square at 630 high, centred,
 * on a blurred, darkened enlargement of itself — no crop, so the title stays
 * readable (seo-discovery "Cover title in the preview").
 */
async function encodeOgFrame(master: Uint8Array): Promise<Buffer> {
	const { width, height } = COVER_SIZES.og;
	const background = await sharp(master)
		.resize(width, height, { fit: "cover" })
		.blur(28)
		.modulate({ brightness: 0.62, saturation: 0.85 })
		.toBuffer();
	const foreground = await sharp(master).resize(height, height).toBuffer();
	return sharp(background)
		.composite([{ input: foreground, left: Math.round((width - height) / 2), top: 0 }])
		.jpeg({ quality: 86, mozjpeg: true })
		.toBuffer();
}

// ---------------------------------------------------------------------------
// Fallback title (design decision 6)
// ---------------------------------------------------------------------------

function escapeXml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function textSvg(
	canvas: number,
	lines: Array<{ text: string; size: number; y: number; fill: string; stroke: number }>,
): string {
	const elements = lines
		.map(
			(line) =>
				`<text x="${canvas / 2}" y="${line.y}" font-family="${FONT_FAMILY}" font-weight="700" font-size="${line.size}" text-anchor="middle" fill="${line.fill}" stroke="#2b1d14" stroke-opacity="0.85" stroke-width="${line.stroke}" stroke-linejoin="round" paint-order="stroke">${escapeXml(line.text)}</text>`,
		)
		.join("");
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">${elements}</svg>`;
}

function renderSvg(svg: string): Resvg {
	return new Resvg(svg, {
		font: { fontFiles: [FONT_FILE], loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
	});
}

/** Rendered width of one line at a size (resvg's bbox of the drawn text). */
function measure(text: string, size: number, canvas: number): number {
	const bbox = renderSvg(
		textSvg(canvas, [{ text, size, y: canvas / 2, fill: "#fff", stroke: 0 }]),
	).getBBox();
	return bbox?.width ?? 0;
}

/** Split a title into at most two balanced lines when one line would be too small. */
export function splitTitle(title: string): string[] {
	const words = title.trim().split(/\s+/);
	if (words.length < 2) {
		return [title.trim()];
	}
	let best = [title.trim()];
	let bestDiff = Number.POSITIVE_INFINITY;
	for (let i = 1; i < words.length; i++) {
		const a = words.slice(0, i).join(" ");
		const b = words.slice(i).join(" ");
		const diff = Math.abs(a.length - b.length);
		if (diff < bestDiff) {
			bestDiff = diff;
			best = [a, b];
		}
	}
	return best;
}

/** The largest size (≤ max) at which every line fits the width. */
function fitSize(lines: string[], maxWidth: number, max: number, canvas: number): number {
	let size = max;
	while (size > 12) {
		if (lines.every((line) => measure(line, size, canvas) <= maxWidth)) {
			return size;
		}
		size = Math.floor(size * 0.92);
	}
	return size;
}

/**
 * Draw the title (and episode title) in the upper third and the author line
 * along the bottom edge of a text-free picture — the fallback when the
 * model keeps misspelling. The spelling is exact by construction.
 */
export async function drawCoverText(
	picture: Uint8Array,
	text: CoverText,
	fill = "#fbf3e4",
): Promise<Uint8Array<ArrayBuffer>> {
	const meta = await sharp(picture).metadata();
	const canvas = Math.min(meta.width ?? 1024, meta.height ?? 1024);
	const maxWidth = canvas * 0.8;

	const oneLine = [text.title.trim()];
	let titleLines = oneLine;
	let titleSize = fitSize(oneLine, maxWidth, canvas * 0.11, canvas);
	if (titleSize < canvas * 0.075) {
		const twoLines = splitTitle(text.title);
		const twoSize = fitSize(twoLines, maxWidth, canvas * 0.1, canvas);
		if (twoSize > titleSize) {
			titleLines = twoLines;
			titleSize = twoSize;
		}
	}
	const drawn: Parameters<typeof textSvg>[1] = [];
	let y = canvas * 0.08 + titleSize;
	for (const line of titleLines) {
		drawn.push({ text: line, size: titleSize, y, fill, stroke: titleSize * 0.12 });
		y += titleSize * 1.08;
	}
	const episodeTitle = text.episodeTitle?.trim();
	if (episodeTitle) {
		const size = fitSize([episodeTitle], maxWidth, titleSize * 0.5, canvas);
		y += size * 0.15;
		drawn.push({ text: episodeTitle, size, y, fill, stroke: size * 0.14 });
	}
	const authorSize = Math.round(canvas * 0.032);
	drawn.push({
		text: AUTHOR_LINE,
		size: authorSize,
		y: canvas - canvas * 0.045,
		fill,
		stroke: authorSize * 0.16,
	});
	const overlay = renderSvg(textSvg(canvas, drawn)).render().asPng();
	const out = await sharp(picture)
		.resize(canvas, canvas, { fit: "cover" })
		.composite([{ input: Buffer.from(overlay), left: 0, top: 0 }])
		.png()
		.toBuffer();
	return new Uint8Array(out);
}
