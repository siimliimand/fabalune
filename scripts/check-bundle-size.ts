// Fails when the compressed Worker bundle exceeds the 7 MiB budget.
// Runs `wrangler deploy --dry-run` on whatever .open-next/ currently holds and parses
// the size Cloudflare itself enforces, so this check and the platform can never drift
// apart — see add-platform-foundation design decision 15 and the task 10.1 requirement
// ("failing above 7 MiB or when the size cannot be read").
//
// The budget is 7 MiB, not the platform limit: Cloudflare rejects Workers above 10 MiB
// gzip on the paid plan, and 7 MiB leaves headroom so the failure shows up in CI as a
// controlled error long before a real deploy would bounce.
import { spawn } from "node:child_process";
import { join } from "node:path";

const REPO_ROOT = join(import.meta.dirname, "..");
const WRANGLER_BIN = join(REPO_ROOT, "node_modules", "wrangler", "bin", "wrangler.js");

const BUDGET_BYTES = 7 * 1024 * 1024; // 7 MiB = 7_340_032 bytes; headroom under the 10 MiB paid-plan limit

// Line format observed on wrangler 4.168.0, printed to stdout without colours when
// piped (verified by running `wrangler deploy --dry-run` against the real build):
//   Total Upload: 5287.62 KiB / gzip: 1111.39 KiB
// The gzip number is the compressed size Cloudflare compares against its upload limit.
const GZIP_SIZE_LINE = /Total Upload:\s*[\d.]+\s*KiB\s*\/\s*gzip:\s*([\d.]+)\s*KiB/;

async function runWranglerDeployDryRun(): Promise<string> {
	const stdout: string[] = [];
	// The wrangler bin is invoked with node directly so the script works regardless of
	// PATH (same spawn style as scripts/seed.ts). No --env: the top-level config is the
	// target on the local machine. --dry-run prints sizes without writing or uploading.
	const child = spawn(process.execPath, [WRANGLER_BIN, "deploy", "--dry-run"], {
		cwd: REPO_ROOT, // wrangler reads ./wrangler.jsonc from here
		stdio: ["ignore", "pipe", "inherit"], // stderr passthrough keeps wrangler's errors/warnings visible
	});
	if (child.stdout) {
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => stdout.push(chunk));
	}
	const code = await new Promise<number | null>((resolve, reject) => {
		child.on("error", reject);
		child.on("exit", (exitCode) => resolve(exitCode));
	});
	if (code !== 0) {
		console.error(
			`wrangler deploy --dry-run failed with exit code ${code} — is there a build in .open-next/? ` +
				"Run the OpenNext build first (opennextjs-cloudflare build), then re-run this check.",
		);
		process.exit(1);
	}
	return stdout.join("");
}

try {
	const wranglerStdout = await runWranglerDeployDryRun();
	const match = GZIP_SIZE_LINE.exec(wranglerStdout);
	if (!match) {
		console.error(
			'Could not parse the bundle size: no "Total Upload: <X> KiB / gzip: <Y> KiB" line ' +
				"in the wrangler deploy --dry-run output. Failing rather than passing unmeasured.",
		);
		process.exit(1);
	}
	const gzipKiB = Number.parseFloat(match[1]);
	if (!Number.isFinite(gzipKiB)) {
		console.error(`Could not parse the gzip size from the matched line: "${match[0]}".`);
		process.exit(1);
	}
	// 1 KiB = 1024 bytes; ceil keeps the measured size conservative against the budget.
	const bytes = Math.ceil(gzipKiB * 1024);
	if (bytes > BUDGET_BYTES) {
		console.error(
			`Worker bundle exceeds budget: ${gzipKiB.toFixed(2)} KiB gzip (${bytes} bytes) ` +
				`is above the 7 MiB budget (${BUDGET_BYTES} bytes).`,
		);
		process.exit(1);
	}
	console.log(`Bundle size check passed: ${gzipKiB.toFixed(2)} KiB gzip of 7 MiB budget.`);
} catch (error) {
	console.error("check-bundle-size: failed:", error instanceof Error ? error.message : error);
	process.exit(1);
}
