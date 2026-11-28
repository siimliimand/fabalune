/**
 * The email query layer (add-weekly-email task 1.3, design decision 3):
 * digest selection and preference helpers, beside the listing discipline of
 * content.ts — published-only at BOTH levels (story + language version),
 * market-restricted versions invisible, applied in SQL. Pages and the
 * orchestrator must not bypass these rules.
 *
 * Relative imports only: workers-runtime tests exercise this module
 * directly (the in-workerd resolver ignores tsconfig paths).
 *
 * Single-source statement sharing (the metrics-script pattern, C10): every
 * digest read is defined ONCE over drizzle's dialect-complete QueryBuilder
 * and consumed two ways — executed against the binding (`db.all(builder)`,
 * the cron path) or serialized with `.toSQL()` into a raw parameterized
 * plan for the pipeline REST client (`pnpm email weekly`). The cron and the
 * laptop script run the SAME statements; they cannot drift. (Boolean
 * literals are inlined as SQL — `= 1`, not a `true` parameter — because the
 * D1 REST params reject JSON booleans while the binding maps them.)
 */

import { and, desc, eq, gt, lte, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/sqlite-core";
import type { Db } from "../../db/client";
import { emailPreferences, stories, storyI18n, user } from "../../db/schema";
import type { StoryType } from "../../db/schema/vocabulary";
import { visibleInMarket } from "./content";

/**
 * One parameterized statement. Structurally the pipeline REST client's
 * `D1Statement` — kept defined here because nothing under `src/` imports
 * `pipeline/` (the one-way import rule); `scripts/` passes these plans
 * straight into the REST client.
 */
export type SqlPlan = {
	sql: string;
	params: ReadonlyArray<string | number | null>;
};

/**
 * An opted-in recipient of the weekly digest: the auth user's address
 * joined in, plus the two timestamps the window start derives from —
 * `last_emailed_at` when an email went out, else the opt-in moment
 * (design decision 3: since we last told them, or since they asked us to).
 */
export type OptedInRecipient = {
	userId: string;
	email: string;
	lastEmailedAt: number | null;
	optedInAt: number;
};

/** The digest's window start for one recipient. */
export function digestWindowStart(recipient: OptedInRecipient): number {
	return recipient.lastEmailedAt ?? recipient.optedInAt;
}

// The digest reads, defined once (see the module note above). The QueryBuilder
// result is an SQLWrapper: executable against a real db AND serializable.
// Every field carries an EXPLICIT alias — the QueryBuilder does not add
// aliases itself, and both executors (binding `db.all()` and the REST
// client) must see the same raw column names to share the mappers below.
function optedInQuery() {
	return new QueryBuilder()
		.select({
			user_id: sql<string>`${emailPreferences.userId}`.as("user_id"),
			email: sql<string>`${user.email}`.as("email"),
			last_emailed_at: sql<number | null>`${emailPreferences.lastEmailedAt}`.as("last_emailed_at"),
			opted_in_at: sql<number>`${emailPreferences.updatedAt}`.as("opted_in_at"),
		})
		.from(emailPreferences)
		.innerJoin(user, eq(user.id, emailPreferences.userId))
		.where(sql`${emailPreferences.weeklyOptIn} = 1`);
}

function newStoriesQuery(lang: string, since: number, until: number) {
	// The feed's public-existence semantic (listFeedItems): a story exists
	// publicly from its language version's review, or from creation when it
	// was never separately reviewed.
	const publishedAt = sql<number>`COALESCE(${storyI18n.reviewedAt}, ${stories.createdAt})`;
	return new QueryBuilder()
		.select({
			story_id: sql<string>`${stories.id}`.as("story_id"),
			slug: sql<string>`${storyI18n.slug}`.as("slug"),
			title: sql<string>`${storyI18n.title}`.as("title"),
			summary: sql<string | null>`${storyI18n.summary}`.as("summary"),
			type: sql<string>`${stories.type}`.as("type"),
			published_at: publishedAt.as("published_at"),
		})
		.from(storyI18n)
		.innerJoin(stories, eq(stories.id, storyI18n.storyId))
		.where(
			and(
				eq(storyI18n.lang, lang),
				eq(stories.status, "published"),
				eq(storyI18n.status, "published"),
				visibleInMarket(lang, until),
				gt(publishedAt, since),
				lte(publishedAt, until),
			),
		)
		.orderBy(desc(publishedAt))
		.limit(DIGEST_CAP);
}

/** The digest features at most three stories (the ADDED requirement). */
export const DIGEST_CAP = 3;

/**
 * Every opted-in user with their address. The join to the auth `user` table
 * also DROPS rows whose user was deleted out from under the preference
 * (deletion wipes both, but the join is the belt to the braces).
 *
 * The row shapes below are exported because the REST path (`pnpm email
 * weekly`) receives the SAME statements' rows over the wire and maps them
 * with the same helpers — one source for the shapes, too.
 */
export type RawOptedInRow = {
	user_id: string;
	email: string;
	last_emailed_at: number | null;
	opted_in_at: number;
};

export function mapOptedInRows(rows: RawOptedInRow[]): OptedInRecipient[] {
	return rows.map((row) => ({
		userId: row.user_id,
		email: row.email,
		lastEmailedAt: row.last_emailed_at,
		optedInAt: row.opted_in_at,
	}));
}

export async function listOptedInUsers(db: Db): Promise<OptedInRecipient[]> {
	return mapOptedInRows(await db.all<RawOptedInRow>(optedInQuery()));
}

/** A story as the digest features it: the public link's pieces + a date. */
export type DigestStory = {
	storyId: string;
	slug: string;
	title: string;
	summary: string | null;
	type: StoryType;
	/** COALESCE(reviewed_at, created_at) — the feed's public-existence semantic. */
	publishedAt: number;
};

export type RawDigestRow = {
	story_id: string;
	slug: string;
	title: string;
	summary: string | null;
	type: StoryType;
	published_at: number;
};

export function mapDigestRows(rows: RawDigestRow[]): DigestStory[] {
	return rows.map((row) => ({
		storyId: row.story_id,
		slug: row.slug,
		title: row.title,
		summary: row.summary,
		type: row.type,
		publishedAt: row.published_at,
	}));
}

/**
 * The stories newly published in the window `(since, until]` of `lang` —
 * the listing discipline (published both levels, visible in the market),
 * tales AND books (a new book is the week's biggest news; the feed's
 * tales-only rule is podcast-episode semantics, not digest semantics),
 * newest first, capped at three (design decision 3).
 */
export async function listNewStories(
	db: Db,
	lang: string,
	since: number,
	until: number,
): Promise<DigestStory[]> {
	return mapDigestRows(await db.all<RawDigestRow>(newStoriesQuery(lang, since, until)));
}

/** Stamp that a digest email actually went out to the user (decision 4: only on send). */
export async function stampEmailed(db: Db, userId: string, at: number): Promise<void> {
	await db
		.update(emailPreferences)
		.set({ lastEmailedAt: at })
		.where(eq(emailPreferences.userId, userId));
}

/** The user's current opt-in state (the account page's server read). */
export async function getWeeklyOptIn(db: Db, userId: string): Promise<boolean> {
	const rows = await db
		.select({ weeklyOptIn: emailPreferences.weeklyOptIn })
		.from(emailPreferences)
		.where(eq(emailPreferences.userId, userId))
		.limit(1);
	return rows[0]?.weeklyOptIn ?? false;
}

/**
 * The stamp as a parameterized plan for the pipeline REST client — the
 * binding path's stampEmailed runs the same statement through drizzle.
 */
export function stampEmailedPlan(userId: string, at: number): SqlPlan {
	return {
		sql: "UPDATE email_preferences SET last_emailed_at = ? WHERE user_id = ?",
		params: [at, userId],
	};
}

/**
 * The digest's two reads as parameterized plans for the pipeline REST
 * client (`pnpm email weekly` — the metrics-script pattern): the SAME
 * QueryBuilder definitions the binding path executes, one source.
 */
export function buildWeeklyPlans(
	lang: string,
	since: number,
	until: number,
): {
	optedIn: SqlPlan;
	newStories: SqlPlan;
} {
	const toPlan = (builder: { toSQL: () => { sql: string; params: unknown[] } }): SqlPlan => {
		const { sql, params } = builder.toSQL();
		return { sql, params: params as ReadonlyArray<string | number | null> };
	};
	return {
		optedIn: toPlan(optedInQuery()),
		newStories: toPlan(newStoriesQuery(lang, since, until)),
	};
}
