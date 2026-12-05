import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Listening-analytics tables (add-listen-tracking, design decision 3). The
 * first-party measurement the roadmap gates are decided from — one event
 * pipeline: player beacon → `listen_events` (raw) → nightly rollup →
 * `listen_rollups`/`listen_user_days` (aggregates) → metric queries.
 *
 * Privacy shape (listening-analytics "No tracking of anonymous listeners"):
 * `listen_events.session_id` is a per-page-load random UUID held in client
 * memory only — never a cookie or storage value — and `user_id` is attached
 * server-side from the session, never from the client body. Raw events are
 * deleted after 35 days (the nightly retention step); aggregates persist.
 *
 * Timestamps follow the content tables: integer Unix milliseconds (UTC),
 * `day`/`month` are UTC 'YYYY-MM-DD'/'YYYY-MM' text so aggregate rows stand
 * alone after raw deletion. Money is integer micro-dollars, never float
 * (add-content-model design decision 4). No foreign keys: integrity is
 * enforced in application code — unknown `chapter_i18n_id`s are dropped by
 * the rollup's join, so spoofed rows cost insert space, never wrong
 * aggregates.
 */

/**
 * One raw listen event as reported by the player (`started`, the three
 * progress milestones, `completed` — see {@link LISTEN_EVENT_TYPES}) or an
 * owner-side funnel event (`paywall_view`, `checkout_started`, emitted from
 * C14/C15's UI work; the rollup columns exist from day one and the gate
 * metrics report zeros until then).
 *
 * - `seconds`: listening seconds accumulated since the session's previous
 *   event (paused time never counts).
 * - `at`: server receive time — the client never sets clocks.
 */
export const listenEvents = sqliteTable(
	"listen_events",
	{
		id: text("id").primaryKey(),
		sessionId: text("session_id").notNull(),
		userId: text("user_id"),
		chapterI18nId: text("chapter_i18n_id").notNull(),
		type: text("type").notNull(),
		seconds: integer("seconds").notNull(),
		at: integer("at").notNull(),
	},
	(table) => [index("listen_events_at_idx").on(table.at)],
);

/**
 * Daily per-episode aggregate — one row per episode language version and UTC
 * day. Story/chapter/lang are denormalized so rows stand alone after the raw
 * events behind them are deleted. Recomputed forward for a 3-day window every
 * night (design decision 4): the upsert overwrites, so re-running converges
 * and late beacons are caught.
 */
export const listenRollups = sqliteTable(
	"listen_rollups",
	{
		day: text("day").notNull(),
		chapterI18nId: text("chapter_i18n_id").notNull(),
		storyId: text("story_id").notNull(),
		chapterId: text("chapter_id").notNull(),
		lang: text("lang").notNull(),
		starts: integer("starts").notNull().default(0),
		completions: integer("completions").notNull().default(0),
		seconds: integer("seconds").notNull().default(0),
		paywallViews: integer("paywall_views").notNull().default(0),
		checkoutStarts: integer("checkout_starts").notNull().default(0),
	},
	(table) => [primaryKey({ columns: [table.day, table.chapterI18nId] })],
);

/**
 * Daily per-listener aggregate — signed-in listeners only (the
 * distinct-listener, paying-share and return metrics read this). Anonymous
 * listening never lands here: there is no cross-session identifier to key a
 * row on, which is the point.
 */
export const listenUserDays = sqliteTable(
	"listen_user_days",
	{
		day: text("day").notNull(),
		userId: text("user_id").notNull(),
		lang: text("lang").notNull(),
		starts: integer("starts").notNull().default(0),
		seconds: integer("seconds").notNull().default(0),
	},
	(table) => [primaryKey({ columns: [table.day, table.userId, table.lang] })],
);

/**
 * Monthly net revenue attributed to a language (listening-analytics
 * "Revenue attribution recording"). `source` is 'owner' until billing
 * attribution becomes automatic (C14+ writes the same table with its own
 * source; the payback report does not change shape).
 */
export const languageRevenue = sqliteTable(
	"language_revenue",
	{
		month: text("month").notNull(),
		lang: text("lang").notNull(),
		netMicros: integer("net_micros").notNull(),
		source: text("source").notNull(),
		note: text("note").notNull().default(""),
	},
	(table) => [primaryKey({ columns: [table.month, table.lang] })],
);

/**
 * Voice sample plays (add-voice-sample, listening-analytics "Voice sample
 * plays"): the ONLY store of sample plays — no raw events, no nightly
 * rollup, nothing any gate metric reads, so `pnpm metrics gates` cannot
 * move (design decision 4). One row per live sample and UTC day,
 * upsert-incremented by POST /api/listen/sample. No visitor or session
 * identifier exists here — counting needs neither, so the anonymity rule
 * holds trivially.
 */
export const voiceSampleDays = sqliteTable(
	"voice_sample_days",
	{
		day: text("day").notNull(),
		sampleId: text("sample_id").notNull(),
		/** Denormalized from the sample row so rows stand alone (the rollups' shape). */
		lang: text("lang").notNull(),
		starts: integer("starts").notNull().default(0),
		completions: integer("completions").notNull().default(0),
	},
	(table) => [primaryKey({ columns: [table.day, table.sampleId] })],
);

export type ListenEvent = typeof listenEvents.$inferSelect;
export type ListenEventInsert = typeof listenEvents.$inferInsert;
export type ListenRollup = typeof listenRollups.$inferSelect;
export type ListenUserDay = typeof listenUserDays.$inferSelect;
export type LanguageRevenue = typeof languageRevenue.$inferSelect;
export type VoiceSampleDay = typeof voiceSampleDays.$inferSelect;
export type VoiceSampleDayInsert = typeof voiceSampleDays.$inferInsert;
