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
 * The rate table. Values are reasonable defaults as of 2026-11; the owner
 * corrects them to the subscribed tier's prices in one place — here.
 */
export const RATES: Readonly<Record<string, Rate>> = {
	// ElevenLabs TTS, per character of text sent. Creators ~$0.22/1k chars;
	// the Pro tier's per-character rate is lower — tune to the subscription.
	"elevenlabs:tts": { unit: "character", usdPerUnit: 0.00018 },
	// ElevenLabs Text to Dialogue, per character (billed like TTS).
	"elevenlabs:dialogue": { unit: "character", usdPerUnit: 0.00018 },
	// ElevenLabs Scribe speech-to-text, per second of transcribed audio
	// (~$0.04/minute on the documented per-minute pricing).
	"elevenlabs:scribe": { unit: "second", usdPerUnit: 0.0007 },
	// The OpenAI-compatible chat client: input vs output token rates
	// (defaults roughly track a mid-tier frontier model; LLM_MODEL decides).
	"llm:input": { unit: "token", usdPerUnit: 0.0000025 },
	"llm:output": { unit: "token", usdPerUnit: 0.00001 },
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
