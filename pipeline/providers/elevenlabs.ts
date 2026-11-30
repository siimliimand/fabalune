// The ElevenLabs seam (add-pipeline-cli design decision 11): a thin adapter
// over the SDK exposing exactly what the steps need — line TTS, Text-to-
// Dialogue chunks, Scribe speech-to-text, pronunciation dictionary upload.
// Everything node/network-specific about the SDK stays behind this file so
// the C21 Workflows move and the offline test rig (task 3.5) can swap it.
//
// §7.7's confirmed constraints are encoded where they bind:
// - dialogue chunks ≤ 2000 characters, ≤ 10 distinct voices per request,
//   previous_request_ids ≤ 3 for continuity across chunks;
// - ≤ 3 pronunciation dictionaries per request;
// - below the Pro tier segments are MP3 192 kbps (the default outputFormat);
// - requests go to the EU-residency host when configured (pipeline/config).

import { ElevenLabsClient, ElevenLabsEnvironment } from "@elevenlabs/elevenlabs-js";
import { z } from "zod";

/** The segment format below the Pro tier (plan §7.7): MP3 192 kbps, 44.1 kHz. */
export const SEGMENT_OUTPUT_FORMAT = "mp3_44100_192" as const;
export type SegmentOutputFormat = typeof SEGMENT_OUTPUT_FORMAT;

/** Mastered output stays 44.1 kHz; the segment format shares the rate. */
export const SEGMENT_SAMPLE_RATE = 44100 as const;

/** §7.7's retry policy: 3 attempts, 2 s apart. */
export const TTS_ATTEMPTS = 3;
export const RETRY_DELAY_MS = 2000;

/** Text-to-Dialogue chunk budget (characters per request). */
export const DIALOGUE_CHUNK_CHARS = 2000;
/** eleven_v4's documented per-request limit — the model-derived dialogue
 * budget (pipeline/config's dialogueChunkChars resolves explicit vs derived). */
export const ELEVEN_V4_DIALOGUE_LIMIT = 100_000;
/** Max distinct voices per dialogue request (the documented limit). */
export const DIALOGUE_MAX_VOICES = 10;
/** Max previous_request_ids per dialogue request (the documented limit). */
export const DIALOGUE_MAX_PREVIOUS_REQUEST_IDS = 3;
/** Max pronunciation dictionaries per request (the documented limit). */
export const MAX_DICTIONARIES_PER_REQUEST = 3;

export type ElevenLabsConfig = {
	apiKey: string;
	/** true → the EU-residency host (ElevenLabsEnvironment.ProductionEu). */
	euHost: boolean;
};

/** The Scribe speech-to-text model used for QA (task 3.4). scribe_v1 is
 * deprecated per the models docs (verified 2026-11-27) — v3 is the current
 * batch model (−27% WER vs v2; numbers_format/secondary_language_codes
 * help the German QA later). */
export const STT_MODEL = "scribe_v3" as const;

/** TTS model for narration — the first-title run compares models (task 6.3). */
export const DEFAULT_TTS_MODEL = "eleven_multilingual_v2" as const;

const scribeWordSchema = z.object({
	text: z.string(),
	start: z.number().nullish(),
	end: z.number().nullish(),
});

const scribeResponseSchema = z.object({
	languageCode: z.string(),
	languageProbability: z.number(),
	text: z.string(),
	words: z.array(scribeWordSchema).default([]),
});
export type ScribeResponse = z.infer<typeof scribeResponseSchema>;

const dictionaryVersionSchema = z.object({
	id: z.string().nullish(),
	versionId: z.string().nullish(),
});
export type DictionaryVersion = z.infer<typeof dictionaryVersionSchema>;

/** A pronunciation-dictionary locator — the SDK's request shape. */
export type DictionaryLocator = { pronunciationDictionaryId: string; versionId: string };

/** One dialogue input: the text and the voice that speaks it. */
export type DialogueInput = { text: string; voiceId: string };

export class ElevenLabsProvider {
	private readonly client: ElevenLabsClient;

	constructor(config: ElevenLabsConfig) {
		this.client = new ElevenLabsClient({
			apiKey: config.apiKey,
			environment: config.euHost ? ElevenLabsEnvironment.ProductionEu : undefined,
		});
	}

	/** Collect a generation stream into bytes (the audio). */
	private async streamToBytes(
		stream: ReadableStream<Uint8Array>,
	): Promise<Uint8Array<ArrayBuffer>> {
		const reader = stream.getReader();
		const chunks: Uint8Array[] = [];
		for (;;) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			chunks.push(value);
		}
		const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
		const bytes = new Uint8Array(total);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.length;
		}
		return bytes;
	}

	/**
	 * Line-by-line TTS (the unejutumaa.ee-proven mode): one request per line,
	 * §7.7's retry policy, per-line pronunciation dictionaries. Returns the
	 * audio bytes; the caller captures cost from the text length.
	 */
	async ttsLine(params: {
		voiceId: string;
		text: string;
		modelId?: string;
		outputFormat?: SegmentOutputFormat;
		pronunciationDictionaryLocators?: DictionaryLocator[];
		voiceSettings?: {
			stability: number;
			similarityBoost: number;
			style: number;
			useSpeakerBoost: boolean;
		};
	}): Promise<Uint8Array<ArrayBuffer>> {
		const response = await this.client.textToSpeech.convert(params.voiceId, {
			text: params.text,
			modelId: params.modelId ?? DEFAULT_TTS_MODEL,
			outputFormat: params.outputFormat ?? SEGMENT_OUTPUT_FORMAT,
			pronunciationDictionaryLocators: params.pronunciationDictionaryLocators,
			voiceSettings: params.voiceSettings,
		});
		if (!(response instanceof ReadableStream)) {
			throw new Error("elevenlabs: textToSpeech returned no audio stream");
		}
		return this.streamToBytes(response);
	}

	/**
	 * Text-to-Dialogue: one request per chunk of lines (≤ 2000 characters,
	 * ≤ 10 distinct voices), with `previous_request_ids` (≤ 3) for continuity.
	 * Returns the audio bytes and the request id the NEXT chunk conditions on.
	 */
	async dialogueChunk(params: {
		inputs: DialogueInput[];
		modelId?: string;
		outputFormat?: SegmentOutputFormat;
		previousRequestIds?: string[];
		pronunciationDictionaryLocators?: DictionaryLocator[];
	}): Promise<{ audio: Uint8Array<ArrayBuffer>; requestId: string | null }> {
		const response = await this.client.textToDialogue
			.convert({
				inputs: params.inputs,
				modelId: params.modelId ?? DEFAULT_TTS_MODEL,
				outputFormat: params.outputFormat ?? SEGMENT_OUTPUT_FORMAT,
				previousRequestIds: params.previousRequestIds,
				pronunciationDictionaryLocators: params.pronunciationDictionaryLocators,
			})
			.withRawResponse();
		const requestId = response.rawResponse.headers.get("x-request-id");
		const stream = response.data;
		if (!(stream instanceof ReadableStream)) {
			throw new Error("elevenlabs: textToDialogue returned no audio stream");
		}
		return { audio: await this.streamToBytes(stream), requestId: requestId ?? null };
	}

	/**
	 * Scribe speech-to-text on a finished master (the qa step's gate).
	 * The response is zod-validated; words carry timing for the alignment.
	 */
	async transcribe(params: { file: Uint8Array; languageCode?: string }): Promise<ScribeResponse> {
		const response = await this.client.speechToText.convert({
			file: new Blob([params.file.buffer as ArrayBuffer], { type: "audio/mpeg" }),
			modelId: STT_MODEL,
			languageCode: params.languageCode,
			timestampsGranularity: "word",
			// The script spells numbers out — the transcript must too, or
			// "six o'clock" arrives as "6 o'clock" (verified live 2026-11-27).
			numbersFormat: "words",
		});
		return scribeResponseSchema.parse({
			languageCode: response.languageCode,
			languageProbability: response.languageProbability,
			text: response.text,
			words: (response.words ?? []).map((word) => ({
				text: word.text,
				start: word.start ?? null,
				end: word.end ?? null,
			})),
		});
	}

	/**
	 * Upload a pronunciation dictionary (PLS/XML) for a language (audio-
	 * narration "Pronunciation list"). Returns the version locator requests
	 * reference; the pipeline stores it under pipeline/dictionaries/<lang>.
	 */
	async uploadDictionary(params: {
		name: string;
		plsContents: string;
	}): Promise<DictionaryVersion> {
		const response = await this.client.pronunciationDictionaries.createFromFile({
			file: new Blob([params.plsContents], { type: "application/xml" }),
			name: params.name,
		});
		return dictionaryVersionSchema.parse({
			id: response.id ?? null,
			versionId: response.versionId ?? null,
		});
	}
}

/**
 * The seam the steps consume (and the offline test rig fakes): everything
 * the pipeline asks of ElevenLabs, nothing more (design decision 11).
 * ElevenLabsProvider implements it structurally.
 */
export interface SpeechProvider {
	ttsLine(params: {
		voiceId: string;
		text: string;
		modelId?: string;
		outputFormat?: SegmentOutputFormat;
		pronunciationDictionaryLocators?: DictionaryLocator[];
		voiceSettings?: {
			stability: number;
			similarityBoost: number;
			style: number;
			useSpeakerBoost: boolean;
		};
	}): Promise<Uint8Array<ArrayBuffer>>;
	dialogueChunk(params: {
		inputs: DialogueInput[];
		modelId?: string;
		outputFormat?: SegmentOutputFormat;
		previousRequestIds?: string[];
		pronunciationDictionaryLocators?: DictionaryLocator[];
	}): Promise<{ audio: Uint8Array<ArrayBuffer>; requestId: string | null }>;
	transcribe(params: { file: Uint8Array; languageCode?: string }): Promise<ScribeResponse>;
	uploadDictionary(params: { name: string; plsContents: string }): Promise<DictionaryVersion>;
}
