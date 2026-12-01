// The state store (add-pipeline-cli design decision 4): manifests live in the
// private bucket so any laptop can resume. The primary implementation is the
// R2 client; a local-directory store exists for offline checks (tests, the
// dry-run demo, `status` without credentials) — it writes into the git-ignored
// pipeline/state/ tree with the same key layout, so the manifest contract is
// identical on both.

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { R2Client } from "./r2-s3";

export interface StateStore {
	/** Read a key's contents; null when absent. */
	read(key: string): Promise<string | null>;
	/** Write a key (create parents as needed). */
	write(key: string, contents: string): Promise<void>;
	/** List keys under a prefix. */
	list(prefix: string): Promise<string[]>;
}

/** The private-bucket store: a thin pass-through over the S3 client. */
export function r2StateStore(r2: R2Client): StateStore {
	return {
		read: (key) =>
			r2.getText(key).catch((error) => {
				if (error instanceof Error && error.name === "R2ObjectNotFound") {
					return null;
				}
				throw error;
			}),
		write: (key, contents) => r2.put(key, contents, "application/json"),
		list: (prefix) => r2.listKeys(prefix),
	};
}

/** The local-directory store (offline/test use). */
export function dirStateStore(root: string): StateStore {
	return {
		read: async (key) => {
			try {
				return await readFile(join(root, key), "utf8");
			} catch {
				return null;
			}
		},
		write: async (key, contents) => {
			const path = join(root, key);
			await mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
			await writeFile(path, contents, "utf8");
		},
		list: async (prefix) => {
			const rootDir = join(root, prefix);
			const entries = await readdir(rootDir, { recursive: true, withFileTypes: true }).catch(
				() => [],
			);
			return (
				entries
					.filter((entry) => entry.isFile())
					// Dirent.parentPath is the FULL directory path (root included),
					// so the key is the path relative to the store root — joining it
					// onto the prefix doubled the key and every lookup missed.
					.map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))
					.sort()
			);
		},
	};
}
