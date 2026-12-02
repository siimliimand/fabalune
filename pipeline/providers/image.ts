// The image seam (add-story-covers design decision 4): OpenRouter's Image
// API — `POST <LLM_BASE_URL>/images`. Verified 2026-12-02: the image
// models (openai/gpt-image-2.6-sunburst) are NOT served on chat completions
// (404), the response is `{ data: [{ b64_json, media_type }], usage: { cost } }`
// and `usage.cost` is the exact USD charge of the call
// (docs/spikes/cover-provider-verification.md). The response is validated
// here, at the boundary, like the chat seam does.

import { z } from "zod";
import type { Micros } from "../../src/lib/pipeline/cost";
import { priceReportedCost } from "../../src/lib/pipeline/pricing";

export type ImageConfig = {
	baseUrl: string;
	apiKey: string;
	model: string;
	quality: "auto" | "low" | "medium" | "high" | "xhigh" | "max";
};

export class ImageError extends Error {
	constructor(
		message: string,
		readonly status?: number,
	) {
		super(message);
		this.name = "ImageError";
	}
}

const imageResponseSchema = z.object({
	data: z
		.array(
			z.object({
				b64_json: z.string().min(1).nullish(),
				url: z.string().url().nullish(),
				media_type: z.string().nullish(),
			}),
		)
		.min(1),
	usage: z.object({ cost: z.number().nonnegative() }).passthrough(),
});

export type GeneratedImage = {
	bytes: Uint8Array<ArrayBuffer>;
	mediaType: string;
	costMicros: Micros;
};

/** HTTP statuses worth one more try (rate limit, upstream trouble). */
const TRANSIENT = new Set([429, 500, 502, 503, 524, 529]);

/** Generate one square image. Transient failures retry with backoff (content-pipeline "Retry of transient failures"). */
export async function generateImage(
	config: ImageConfig,
	prompt: string,
	options: { attempts?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<GeneratedImage> {
	const attempts = options.attempts ?? 3;
	const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
	let lastError: ImageError | null = null;
	for (let attempt = 1; attempt <= attempts; attempt++) {
		try {
			return await requestOnce(config, prompt);
		} catch (error) {
			if (!(error instanceof ImageError) || !error.status || !TRANSIENT.has(error.status)) {
				throw error;
			}
			lastError = error;
			if (attempt < attempts) {
				await sleep(2_000 * 2 ** (attempt - 1));
			}
		}
	}
	throw lastError ?? new ImageError("image generation failed");
}

async function requestOnce(config: ImageConfig, prompt: string): Promise<GeneratedImage> {
	const response = await fetch(`${config.baseUrl.replace(/\/$/, "")}/images`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${config.apiKey}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({
			model: config.model,
			prompt,
			aspect_ratio: "1:1",
			quality: config.quality,
			// PNG master: lossless, re-encoded into every published size.
			output_format: "png",
			response_format: "b64_json",
		}),
	});
	const body: unknown = await response.json().catch(() => null);
	if (!response.ok) {
		const message =
			(body as { error?: { message?: string } } | null)?.error?.message ?? JSON.stringify(body);
		throw new ImageError(
			`image generation failed (HTTP ${response.status}): ${message}`,
			response.status,
		);
	}
	const parsed = imageResponseSchema.safeParse(body);
	if (!parsed.success) {
		throw new ImageError(`image API returned an unexpected shape: ${parsed.error.message}`);
	}
	const first = parsed.data.data[0];
	let bytes: Uint8Array<ArrayBuffer>;
	if (first.b64_json) {
		bytes = new Uint8Array(Buffer.from(first.b64_json, "base64"));
	} else if (first.url) {
		const download = await fetch(first.url);
		if (!download.ok) {
			throw new ImageError(`image download failed (HTTP ${download.status})`, download.status);
		}
		bytes = new Uint8Array(await download.arrayBuffer());
	} else {
		throw new ImageError("image API returned neither b64_json nor url");
	}
	const priced = priceReportedCost(`${config.model} image`, parsed.data.usage.cost);
	return { bytes, mediaType: first.media_type ?? "image/png", costMicros: priced.costMicros };
}
