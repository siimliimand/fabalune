import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Per-user account data of migration 0005 (add-free-accounts design decision
 * 7): favorites, server-side playback progress, and the email-preferences
 * row C12 wires its opt-in into. The tables follow the store's conventions
 * (billing.ts): ids are application ULIDs, timestamps integer Unix
 * milliseconds (UTC), and the composite primary keys make the endpoints'
 * writes naturally idempotent (toggle/upsert).
 *
 * No foreign keys: the link from `user_id` to the auth `user` table is
 * enforced in application code, exactly like `subscriptions.user_id` — the
 * account-deletion wipe (design decision 5) deletes these rows explicitly in
 * one transaction.
 */

/**
 * One user's favorite stories. Favorites are per STORY, not per language
 * version (design decision 3): a favorite survives switching the reading
 * language, and the account page resolves the best-available version at
 * render time. The pair is the primary key, so re-favoriting is a no-op and
 * the toggle endpoint is idempotent.
 */
export const favorites = sqliteTable(
	"favorites",
	{
		userId: text("user_id").notNull(),
		storyId: text("story_id").notNull(),
		createdAt: integer("created_at").notNull(),
	},
	(table) => [primaryKey({ columns: [table.userId, table.storyId] })],
);

/**
 * The server-side playback position of one chapter LANGUAGE VERSION
 * (`chapter_i18n.id` — the id pages already pass the player and analytics
 * use, design decision 4). `updated_at` is the SERVER's receive time, so
 * client clocks never decide which of two devices' positions wins.
 */
export const progress = sqliteTable(
	"progress",
	{
		userId: text("user_id").notNull(),
		chapterI18nId: text("chapter_i18n_id").notNull(),
		positionS: integer("position_s").notNull(),
		updatedAt: integer("updated_at").notNull(),
	},
	(table) => [primaryKey({ columns: [table.userId, table.chapterI18nId] })],
);

/**
 * The per-user email preferences (the plan's migration-table row). Created
 * in 0005 intentionally UNUSED until add-weekly-email (C12) built the opt-in
 * UI, the sending and the unsubscribe link on top of it.
 *
 * `last_emailed_at` (migration 0006, C12 design decision 7) is stamped only
 * when a digest email ACTUALLY goes out (runWeeklyEmail, design decision 4):
 * a failed run never moves it, so the next run's window still reaches back.
 * Flipping the opt-in off → on clears it — a returning user's next digest
 * covers what is new since they came back, not a backlog (decision 1).
 */
export const emailPreferences = sqliteTable("email_preferences", {
	userId: text("user_id").primaryKey(),
	weeklyOptIn: integer("weekly_opt_in", { mode: "boolean" }).default(false).notNull(),
	updatedAt: integer("updated_at").notNull(),
	lastEmailedAt: integer("last_emailed_at"),
});

export type Favorite = typeof favorites.$inferSelect;
export type FavoriteInsert = typeof favorites.$inferInsert;
export type ProgressRow = typeof progress.$inferSelect;
export type ProgressInsert = typeof progress.$inferInsert;
export type EmailPreferencesRow = typeof emailPreferences.$inferSelect;
