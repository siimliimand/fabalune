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
	// The OpenAI-compatible chat client: input vs output token rates
	// (OpenAI gpt-4.1 via OpenRouter: $2/M input, $8/M output).
	"llm:input": { unit: "token", usdPerUnit: 0.000002 },
	"llm:output": { unit: "token", usdPerUnit: 0.000008 },
};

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
