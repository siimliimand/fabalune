/**
 * The pricing table (add-pipeline-cli design decision 10): provider × model
 * rates for cost-per-request capture and batch estimates. The table is
 * deliberately plain data — the owner updates the rates to their current
 * tier's prices without touching any code — and every rate carries its
 * unit. Requests are priced at request time (the provider APIs do not
 * return per-request cost), and ElevenLabs' usage endpoints stay available
 * for reconciliation in the owner runbook.
 */

import { type Micros, type PricedRequest, usdToMicros } from "./cost";

/** A rate: USD per one unit (character, second, or token). */
export type Rate = {
	readonly unit: "character" | "second" | "token";
	/** USD per single unit — kept tiny on purpose (usdToMicros rounds at the edge). */
	readonly usdPerUnit: number;
};

/**
 * The rate table. Values are the VERIFIED ElevenLabs list prices (API line,
 * 2026-11-27 — see docs/owner-runbook.md, "Picking the ElevenLabs plan"):
 * TTS/Dialogue $0.08 per 1,000 chars for v2/v3/v4; Scribe $0.20 per audio-
 * hour (per-second metering); the LLM defaults track OpenAI gpt-4.1 via
 * OpenRouter. The owner reconciles against the provider dashboards and
 * updates the rates here in one place.
 */
export const RATES: Readonly<Record<string, Rate>> = {
	// ElevenLabs TTS, per character of text sent ($0.08/1k chars, v2/v3/v4).
	"elevenlabs:tts": { unit: "character", usdPerUnit: 0.00008 },
	// ElevenLabs Text to Dialogue, per character (billed like TTS).
	"elevenlabs:dialogue": { unit: "character", usdPerUnit: 0.00008 },
	// ElevenLabs Scribe speech-to-text, per second of transcribed audio
	// ($0.20 per audio-hour, per-second metering).
	"elevenlabs:scribe": { unit: "second", usdPerUnit: 0.0000556 },
	// The OpenAI-compatible chat client, per model (verified on OpenRouter's
	// published catalog 2026-11-28). Keys are `llm:<model with / → _>:input|output`
	// — priceLlmUsage derives them, so a new model is a rate-table line, not
	// code. gpt-6.2 Sol: near-Astra reasoning tier, $2/M in, $10/M out;
	// gpt-6 Luna: the efficiency tier, $0.10/M in, $0.50/M out; gpt-4.1 kept
	// as the documented fallback.
	"llm:openai_gpt-6.2-sol:input": { unit: "token", usdPerUnit: 0.000002 },
	"llm:openai_gpt-6.2-sol:output": { unit: "token", usdPerUnit: 0.00001 },
	"llm:openai_gpt-6-luna:input": { unit: "token", usdPerUnit: 0.0000001 },
	"llm:openai_gpt-6-luna:output": { unit: "token", usdPerUnit: 0.0000005 },
	"llm:openai_gpt-4.1:input": { unit: "token", usdPerUnit: 0.000002 },
	"llm:openai_gpt-4.1:output": { unit: "token", usdPerUnit: 0.000008 },
};

/**
 * Price one LLM call from the usage the chat seam reports (input vs output
 * tokens). Reasoning tokens arrive inside completion_tokens, so the output
 * rate covers them. Unknown models fail loudly here, at the seam.
 */
export function priceLlmUsage(
	model: string,
	usage: { inputTokens: number; outputTokens: number },
): PricedRequest {
	const key = model.replaceAll("/", "_");
	const input = priceRequest(`llm:${key}:input`, `${model} input`, usage.inputTokens);
	const output = priceRequest(`llm:${key}:output`, `${model} output`, usage.outputTokens);
	return {
		label: `${model} (${usage.inputTokens} in / ${usage.outputTokens} out)`,
		costMicros: (input.costMicros + output.costMicros) as Micros,
	};
}

/**
 * Price one provider request. `rateKey` must exist — a typo must fail loudly,
 * not silently cost nothing.
 */
export function priceRequest(rateKey: string, label: string, units: number): PricedRequest {
	const rate = RATES[rateKey];
	if (!rate) {
		throw new Error(`pricing: no rate registered for "${rateKey}" (add it to RATES)`);
	}
	const costMicros: Micros = usdToMicros(units * rate.usdPerUnit);
	return { label, costMicros };
}
