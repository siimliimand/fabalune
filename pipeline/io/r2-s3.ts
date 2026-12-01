// The laptop→R2 client (add-pipeline-cli design decision 2): the S3-compatible
// API via aws4fetch (R2's documented tiny S3 client — the one dependency the
// plan's stack table doesn't name, recorded in the design) against
// https://<account>.r2.cloudflarestorage.com. put/get/head/delete is the whole
// surface the steps need.

import { AwsClient } from "aws4fetch";

export type R2S3Config = {
	accountId: string;
	accessKeyId: string;
	secretAccessKey: string;
	bucket: string;
};

export class R2S3Error extends Error {
	constructor(
		message: string,
		readonly status?: number,
	) {
		super(message);
		this.name = "R2S3Error";
	}
}

export class R2ObjectNotFound extends Error {
	constructor(readonly key: string) {
		super(`r2 object not found: ${key}`);
		this.name = "R2ObjectNotFound";
	}
}

/** The object URL: each key segment percent-encoded, slashes kept. */
export function r2ObjectUrl(base: string, key: string): string {
	return `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export class R2Client {
	private readonly aws: AwsClient;
	private readonly base: string;

	constructor(readonly config: R2S3Config) {
		this.aws = new AwsClient({
			accessKeyId: config.accessKeyId,
			secretAccessKey: config.secretAccessKey,
			service: "s3",
			region: "auto",
		});
		this.base = `https://${config.accountId}.r2.cloudflarestorage.com/${config.bucket}`;
	}

	private url(key: string): string {
		// Keys are forward-slash paths; each segment is percent-encoded and the
		// slashes kept (a no-op for the validated keys the pipeline writes).
		return r2ObjectUrl(this.base, key);
	}

	/** PUT an object. `contentType` matters for the audio stream's headers. */
	async put(
		key: string,
		body: Uint8Array<ArrayBuffer> | string,
		contentType: string = "application/octet-stream",
	): Promise<void> {
		const response = await this.aws.fetch(this.url(key), {
			method: "PUT",
			body,
			headers: { "content-type": contentType },
		});
		if (!response.ok) {
			throw new R2S3Error(`PUT ${key} failed: HTTP ${response.status}`, response.status);
		}
	}

	/** GET an object's bytes; throws R2ObjectNotFound on a 404. */
	async get(key: string): Promise<Uint8Array<ArrayBuffer>> {
		const response = await this.aws.fetch(this.url(key), { method: "GET" });
		if (response.status === 404) {
			throw new R2ObjectNotFound(key);
		}
		if (!response.ok) {
			throw new R2S3Error(`GET ${key} failed: HTTP ${response.status}`, response.status);
		}
		const buffer = await response.arrayBuffer();
		return new Uint8Array(buffer);
	}

	/** GET an object as text (manifests, scripts, sheets). */
	async getText(key: string): Promise<string> {
		return new TextDecoder().decode(await this.get(key));
	}

	/**
	 * HEAD an object; null when absent. Placement, re-merge skips and the
	 * cover-approval gate all ask "does this exist" without downloading.
	 */
	async head(key: string): Promise<{ bytes: number; contentType: string } | null> {
		const response = await this.aws.fetch(this.url(key), { method: "HEAD" });
		if (response.status === 404) {
			return null;
		}
		if (!response.ok) {
			throw new R2S3Error(`HEAD ${key} failed: HTTP ${response.status}`, response.status);
		}
		return {
			bytes: Number(response.headers.get("content-length") ?? 0),
			contentType: response.headers.get("content-type") ?? "application/octet-stream",
		};
	}

	/** DELETE an object; absent objects delete silently (S3 semantics). */
	async delete(key: string): Promise<void> {
		const response = await this.aws.fetch(this.url(key), { method: "DELETE" });
		if (!response.ok && response.status !== 404) {
			throw new R2S3Error(`DELETE ${key} failed: HTTP ${response.status}`, response.status);
		}
	}

	/** List keys under a prefix (the status command's manifest discovery). */
	async listKeys(prefix: string): Promise<string[]> {
		const keys: string[] = [];
		let continuationToken: string | undefined;
		do {
			const url = new URL(this.base);
			url.searchParams.set("list-type", "2");
			url.searchParams.set("prefix", prefix);
			if (continuationToken) {
				url.searchParams.set("continuation-token", continuationToken);
			}
			const response = await this.aws.fetch(url, { method: "GET" });
			if (!response.ok) {
				throw new R2S3Error(`LIST ${prefix} failed: HTTP ${response.status}`, response.status);
			}
			const xml = await response.text();
			// Minimal XML walk: S3 list-v2 replies <Contents><Key>…</Key></Contents>.
			for (const match of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) {
				keys.push(decodeURIComponent(match[1]));
			}
			const token = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1];
			continuationToken = token ? decodeURIComponent(token) : undefined;
		} while (continuationToken);
		return keys;
	}
}
