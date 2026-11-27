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
