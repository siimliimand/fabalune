// Generates every site icon from ONE mark: public/favicon.svg plus the PNGs
// the manifest, iOS and the homepage's Organization logo point at. Run it
// manually and commit the results:
//
//   pnpm exec tsx scripts/generate-icons.ts
//
// The mark (2026-12-03, owner's pick "A"): a warm crescent moon and a small
// star on the bedtime ground — DESIGN.md's bedtime-bg (#14110d) with a soft
// moon gold. The PNGs used to be made by hand and drifted from the favicon
// (they lost its glyph); rendering all of them here from the same paths keeps
// them identical. @resvg/resvg-js is already a dependency.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

const GROUND = "#14110d";
const MOON = "#f1d9a0";

// A disc of r=166 at (232,272) minus a disc of r=148 offset up-right, plus a
// four-point star. Everything sits within 195px of the centre, inside the
// maskable safe zone (a 205px circle), so the same artwork serves every icon.
const MARK = [
	`<path fill="${MOON}" d="M218.13 106.58A166 166 0 1 0 380.12 346.95A148 148 0 0 1 218.13 106.58Z"/>`,
	`<path fill="${MOON}" d="M352 132l13 33 33 13-33 13-13 33-13-33-33-13 33-13z"/>`,
].join("");

/** Rounded tile for places that show the icon as-is (browser tab, "any"
 * manifest icons, the Organization logo); full-bleed square where the
 * platform applies its own mask (iOS, Android maskable). */
function svg(rounded: boolean): string {
	const radius = rounded ? 112 : 0;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${radius}" fill="${GROUND}"/>${MARK}</svg>\n`;
}

const PUBLIC = join(import.meta.dirname, "..", "public");

function png(source: string, size: number, file: string): void {
	const image = new Resvg(source, { fitTo: { mode: "width", value: size } }).render();
	writeFileSync(join(PUBLIC, file), image.asPng());
}

const tile = svg(true);
const square = svg(false);

writeFileSync(join(PUBLIC, "favicon.svg"), tile);
png(tile, 192, "icon-192.png");
png(tile, 512, "icon-512.png");
png(square, 512, "icon-maskable-512.png");
png(square, 180, "apple-touch-icon.png");

console.log("Wrote favicon.svg, icon-192/512, icon-maskable-512, apple-touch-icon to public/");
