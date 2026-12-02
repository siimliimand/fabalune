// The LLM seam (add-pipeline-cli design decision 11): an OpenAI-compatible
// chat client over fetch — `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` are
// the plan's own environment names, so the owner picks the provider without a
// code change. The retell/localize/script steps need structured JSON back:
// `chatJson` requests JSON (response_format when supported) and zod-validates
// the parsed content, so a chatty model fails at the seam, not downstream.

import { z } from "zod";

export type LlmConfig = {
	baseUrl: string;
	apiKey: string;
	model: string;
	/**
	 * The GPT-6 reasoning family bills thinking tokens as output and DEFAULTS
	 * to medium effort — pin it explicitly (config LLM_REASONING_EFFORT).
	 * Empty/undefined = don't send (non-reasoning models such as gpt-4.1
	 * reject the parameter).
	 */
	reasoningEffort?: string;
};

/** A multimodal content part (add-story-covers: the title reader sends the image). */
export type ChatContentPart =
	| { type: "text"; text: string }
	| { type: "image_url"; image_url: { url: string } };

export type ChatMessage = { role: "system" | "user"; content: string | ChatContentPart[] };

/** Rates for the cost module (input vs output tokens, src/lib/pipeline/pricing). */
export type LlmUsage = {
	inputTokens: number;
	outputTokens: number;
};

export class LlmError extends Error {
	constructor(
		message: string,
		readonly status?: number,
	) {
		super(message);
		this.name = "LlmError";
	}
}

const completionSchema = z.object({
	choices: z
		.array(
			z.object({
				message: z.object({
					content: z.string().nullish(),
				}),
			}),
		)
		.min(1),
	usage: z
		.object({
			prompt_tokens: z.number().default(0),
			completion_tokens: z.number().default(0),
		})
		.default({ prompt_tokens: 0, completion_tokens: 0 }),
});

const jsonFence = /^```(?:json)?\s*([\s\S]*?)\s*```$/;

const JSON_INSTRUCTION = "\n\nRespond with valid json only.";

function withJsonInstruction(content: string | ChatContentPart[]): string | ChatContentPart[] {
	return typeof content === "string"
		? `${content}${JSON_INSTRUCTION}`
		: [...content, { type: "text", text: JSON_INSTRUCTION.trim() }];
}

/**
 * One chat completion returning structured JSON. `schema` validates the
 * parsed object — a model that returns prose or a wrong shape throws here,
 * at the seam. Code fences are tolerated (models add them unprompted).
 *
 * Hardening (verified via OpenRouter 2026-11-27): OpenAI-class providers
 * reject `response_format: json_object` unless the word "json" appears in
 * the messages — some routes enforce it strictly even when the prompt
 * clearly asks for JSON. The seam therefore always appends an explicit
 * json instruction, so no prompt wording can trip it.
 */
export async function chatJson<T>(
	config: LlmConfig,
	params: {
		messages: ChatMessage[];
		schema: z.ZodType<T>;
		/** Ask for the JSON response format (OpenAI-compatible providers). */
		jsonMode?: boolean;
		temperature?: number;
	},
): Promise<{ data: T; usage: LlmUsage }> {
	const jsonMode = params.jsonMode !== false;
	const last = params.messages[params.messages.length - 1];
	const messages = jsonMode
		? [
				...params.messages.slice(0, -1),
				{
					role: last?.role ?? "user",
					content: withJsonInstruction(last?.content ?? ""),
				},
			]
		: params.messages;
	const response = await fetch(`${config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${config.apiKey}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({
			model: config.model,
			messages,
			temperature: params.temperature,
			// Reasoning-family models (GPT-6 Sol/Luna) default to medium effort
			// and bill thinking tokens as output — only sent when configured.
			...(config.reasoningEffort ? { reasoning_effort: config.reasoningEffort } : {}),
			...(jsonMode ? { response_format: { type: "json_object" } } : {}),
		}),
	});
	const body: unknown = await response.json().catch(() => null);
	const parsed = completionSchema.safeParse(body);
	if (!response.ok || !parsed.success) {
		throw new LlmError(
			`LLM chat completion failed (HTTP ${response.status}): ${JSON.stringify(body)}`,
			response.status,
		);
	}
	const content = parsed.data.choices[0]?.message?.content;
	if (!content) {
		throw new LlmError("LLM returned an empty completion");
	}
	const fenced = content.trim().match(jsonFence);
	const jsonText = fenced ? fenced[1] : content.trim();
	let value: unknown;
	try {
		value = JSON.parse(jsonText);
	} catch {
		throw new LlmError(`LLM returned non-JSON content: ${content.slice(0, 200)}…`);
	}
	return {
		data: params.schema.parse(value),
		usage: {
			inputTokens: parsed.data.usage.prompt_tokens,
			outputTokens: parsed.data.usage.completion_tokens,
		},
	};
}
