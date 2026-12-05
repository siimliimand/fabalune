/**
 * Canonical status and type vocabularies of the content tables
 * (add-content-model design decision 2). The columns stay plain TEXT in the
 * database — no CHECK constraints — so evolving a vocabulary is a code
 * change, not a table-rebuild migration; these unions and guards are the
 * application-level contract the schema header on content.ts refers to.
 *
 * Publication rule (decision 2): visitor-facing queries only ever see
 * `published`; `draft` and `beta` are reachable only through explicit
 * include-unpublished flags for pipeline and admin work
 * (src/db/queries/content.ts owns those flags).
 */

/** What a story is: a single-chapter tale or a multi-chapter book. */
export const STORY_TYPES = ["tale", "book"] as const;
export type StoryType = (typeof STORY_TYPES)[number];

export function isStoryType(value: string): value is StoryType {
	return (STORY_TYPES as readonly string[]).includes(value);
}

/**
 * Editorial state of one story language version (content-catalog
 * "Publication state per language"): a language version is indexed only
 * after a native reviewer signs off (`reviewed_by`/`reviewed_at`), `beta`
 * carries the noindex/beta-label behaviour of the localization spec, and
 * `draft` is pre-review work.
 */
export const STORY_I18N_STATUSES = ["draft", "beta", "published"] as const;
export type StoryI18nStatus = (typeof STORY_I18N_STATUSES)[number];

export function isStoryI18nStatus(value: string): value is StoryI18nStatus {
	return (STORY_I18N_STATUSES as readonly string[]).includes(value);
}

/**
 * Lifecycle of one narrated audio asset (audio-narration): `pending` —
 * narration requested, not started; `generating` — a provider run is in
 * flight; `qa` — generated, awaiting the quality bar (plan §2.4); `ready` —
 * streamable; `error` — the run failed.
 */
export const AUDIO_STATUSES = ["pending", "generating", "qa", "ready", "error"] as const;
export type AudioStatus = (typeof AUDIO_STATUSES)[number];

export function isAudioStatus(value: string): value is AudioStatus {
	return (AUDIO_STATUSES as readonly string[]).includes(value);
}

/**
 * What one listen event records (listening-analytics "First-party listen
 * events", add-listen-tracking design decision 3). The player emits
 * `started`, the three progress milestones and `completed`; `paywall_view`
 * and `checkout_started` are the funnel events of the gate metrics, emitted
 * by the paywall stage's UI (C14/C15) — the storage and queries exist from
 * day one and report zeros until then.
 */
export const LISTEN_EVENT_TYPES = [
	"started",
	"pct25",
	"pct50",
	"pct75",
	"completed",
	"paywall_view",
	"checkout_started",
] as const;
export type ListenEventType = (typeof LISTEN_EVENT_TYPES)[number];

export function isListenEventType(value: string): value is ListenEventType {
	return (LISTEN_EVENT_TYPES as readonly string[]).includes(value);
}

/**
 * Where a `language_revenue` row's numbers come from (listening-analytics
 * "Revenue attribution recording"): `owner` is the monthly manual record
 * until billing attribution is automatic.
 */
export const REVENUE_SOURCES = ["owner"] as const;
export type RevenueSource = (typeof REVENUE_SOURCES)[number];

export function isRevenueSource(value: string): value is RevenueSource {
	return (REVENUE_SOURCES as readonly string[]).includes(value);
}

/**
 * Lifecycle of one voice sample (audio-narration "Voice sample",
 * add-voice-sample design decision 1): `draft` — cut, loudness-checked,
 * awaiting the human listen; `live` — approved, offered on the home page
 * (at most one per language, enforced by the partial unique index);
 * `retired` — replaced or withdrawn: no longer offered anywhere.
 */
export const VOICE_SAMPLE_STATUSES = ["draft", "live", "retired"] as const;
export type VoiceSampleStatus = (typeof VOICE_SAMPLE_STATUSES)[number];

export function isVoiceSampleStatus(value: string): value is VoiceSampleStatus {
	return (VOICE_SAMPLE_STATUSES as readonly string[]).includes(value);
}

/**
 * What one voice-sample beacon records (add-voice-sample design decision
 * 4). Only start and complete exist — a 30–45 s excerpt has no milestones.
 */
export const SAMPLE_PLAY_TYPES = ["start", "complete"] as const;
export type SamplePlayType = (typeof SAMPLE_PLAY_TYPES)[number];

export function isSamplePlayType(value: string): value is SamplePlayType {
	return (SAMPLE_PLAY_TYPES as readonly string[]).includes(value);
}
