// Fails when any file under src/ declares the Next.js edge runtime.
// The app must run on the Workers (nodejs_compat) runtime only —
// see openspec platform-foundation: "Edge runtime declared".
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..", "src");
const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts"]);
// `export const runtime = "edge"` in any spelling the docs use.
const EDGE_DECLARATION = /export\s+const\s+runtime\s*=\s*["']edge["']/;

function collect(dir: string): string[] {
	const found = [];
	for (const entry of readdirSync(dir)) {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) {
			found.push(...collect(path));
		} else if (EXTENSIONS.has(join(entry).slice(join(entry).lastIndexOf(".")))) {
			found.push(path);
		}
	}
	return found;
}

const offenders = [];
for (const path of collect(SRC)) {
	const source = readFileSync(path, "utf8");
	if (EDGE_DECLARATION.test(source)) {
		offenders.push(path);
	}
}

if (offenders.length > 0) {
	console.error("Files under src/ declare the edge runtime:");
	for (const path of offenders) {
		console.error(`  ${path}`);
	}
	process.exit(1);
}

console.log("Edge-runtime check passed: no edge runtime declarations in src/.");
