// Generates the committed front-door illustration renditions
// (refine-chooser-front-door tasks 1.3/1.4, design decisions 3, 4 and 6):
// the tracked master `pipeline/front-door/fabaluna.v1.png` — the only copy
// outside the owner's Downloads folder — becomes three same-origin WebP
// renditions for the chooser and, if the owner approved the crop, the
// default social card. Run manually and commit the result:
//
//   pnpm exec tsx scripts/generate-front-door.ts
//
// The 1536 rendition must stay at or under 250 KB (design decision 3): the
// script fails above it, the same discipline as the podcast art's Apple
// limit. A regenerated picture (v2) updates MASTER, the three output
// names and the chooser's srcset together.

import { statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const MASTER = join(import.meta.dirname, "..", "pipeline", "front-door", "fabaluna.v1.png");
const FRONT_DOOR_DIR = join(import.meta.dirname, "..", "public", "front-door");
const OG_PATH = join(import.meta.dirname, "..", "public", "og-default.jpg");
const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const MAX_LARGEST_BYTES = 250 * 1024;

// The master is dense gouache texture, so quality 54 with effort 6 is
// what keeps the 1536 rendition under the 250 KB budget (design decision
// 3); a 2×-zoom inspection of the lettering, the front-row faces and the
// goat kids showed no visible loss at that setting. One quality for all
// three sizes keeps the picture identical everywhere and the sizes
// monotonic in bytes.
const WEBP_QUALITY = 54;
const WEBP_EFFORT = 6;
const RENDITIONS = [{ width: 768 }, { width: 1152 }, { width: 1536 }];

async function main(): Promise<void> {
	for (const rendition of RENDITIONS) {
		const out = join(FRONT_DOOR_DIR, `fabaluna.v1-${rendition.width}.webp`);
		const info = await sharp(MASTER)
			.resize({ width: rendition.width, kernel: "lanczos3" })
			.webp({ quality: WEBP_QUALITY, effort: WEBP_EFFORT })
			.toFile(out);
		const kB = (info.size / 1024).toFixed(0);
		console.log(`front-door: wrote ${out} (${info.width}x${info.height}, ${kB} kB)`);
		if (rendition.width === 1536 && info.size > MAX_LARGEST_BYTES) {
			throw new Error(
				`the 1536 rendition is ${info.size} bytes — the limit is ${MAX_LARGEST_BYTES} ` +
					"(design decision 3): lower the quality or regenerate the picture",
			);
		}
	}
	// The default social card (task 1.4, design decision 6): the 3:2 picture
	// cropped to 1200×630 anchored at the top — the painted name and the
	// faces stay in, the book's lower edge is lost. JPEG (the covers' og
	// frame encoding): the same crop as a PNG weighs 2 MB, over the card's
	// practical budget — hence the .jpg name (design amendment, decision 6).
	await sharp(MASTER)
		.resize({ width: OG_WIDTH, kernel: "lanczos3" })
		.extract({ left: 0, top: 0, width: OG_WIDTH, height: OG_HEIGHT })
		.jpeg({ quality: 85, mozjpeg: true })
		.toFile(OG_PATH);
	const ogBytes = statSync(OG_PATH).size;
	const ogKB = (ogBytes / 1024).toFixed(0);
	console.log(`front-door: wrote ${OG_PATH} (${OG_WIDTH}x${OG_HEIGHT}, ${ogKB} kB)`);
}

main().catch((error: unknown) => {
	console.error("front-door: failed:", error instanceof Error ? error.message : error);
	process.exit(1);
});
