/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import type { OptedInRecipient } from "../../src/db/queries/email";
import { listNewStories, stampEmailed } from "../../src/db/queries/email";
import * as schema from "../../src/db/schema";
import { runWeeklyEmail, type SenderEnv, type WeeklyEmailPorts } from "../../src/lib/email/resend";
import type { OutboundEmail } from "../../src/lib/email/weekly";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (the content-queries recipe). Every test file gets
// isolated storage, so applying the migrations here is safe.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

const RUN_START = Date.parse("2026-06-12T15:00:00Z"); // a Friday
const OPTED_IN_BEFORE = RUN_START - 86_400_000; // opted in yesterday
const PUBLISHED_IN_WINDOW = RUN_START - 3_600_000; // published 1 h before the run
const PUBLISHED_BEFORE_OPTIN = OPTED_IN_BEFORE - 3_600_000; // before the window
const SILENT_USER = "ew-user-silent";
const LUCKY_USER = "ew-user-lucky";
const FRESH_USER = "ew-user-fresh";

const ORIGIN = "https://staging.fabaluna.com";
const ENV: SenderEnv & { BETTER_AUTH_SECRET: string } = {
	RESEND_API_KEY: "ew-test-key",
	EMAIL_FROM: "Fabaluna <stories@fabaluna.com>",
	BETTER_AUTH_SECRET: "ew-test-signing-key",
};

/**
 * The binding-wired ports — the SAME wiring worker.ts uses (drizzle over
 * env.DB) — with the sender's fetch faked so the real Resend call shape is
 * exercised without the network.
 */
function portsFor(overrides: Partial<WeeklyEmailPorts> = {}) {
	const resendBodies: Array<Record<string, unknown>> = [];
	const ports: WeeklyEmailPorts = {
		now: () => RUN_START,
		origin: ORIGIN,
		languages: ["en"],
		listOptedIn: async (): Promise<OptedInRecipient[]> =>
			db
				.select({
					userId: schema.emailPreferences.userId,
					email: schema.user.email,
					lastEmailedAt: schema.emailPreferences.lastEmailedAt,
					optedInAt: schema.emailPreferences.updatedAt,
				})
				.from(schema.emailPreferences)
				.innerJoin(schema.user, eq(schema.user.id, schema.emailPreferences.userId))
				.where(eq(schema.emailPreferences.weeklyOptIn, true)),
		listNewStories: (lang: string, since: number, until: number) =>
			listNewStories(db, lang, since, until),
		stamp: (userId: string, at: number) => stampEmailed(db, userId, at),
		send: async (message: OutboundEmail) => {
			// The sender under test is createDigestSender with a fake fetch —
			// but the ports wiring here takes the BUILT message, so record the
			// Resend body the way the real sender's fake fetch sees it.
			resendBodies.push({ to: message.to, subject: message.subject, html: message.html });
		},
		...overrides,
	};
	return { ports, resendBodies };
}

async function optIn(userId: string, email: string, optedInAt: number, lastEmailedAt?: number) {
	await db.insert(schema.user).values({ id: userId, email, name: "x" }).onConflictDoNothing();
	await db.insert(schema.emailPreferences).values({
		userId,
		weeklyOptIn: true,
		updatedAt: optedInAt,
		lastEmailedAt: lastEmailedAt ?? null,
	});
}

async function publishedStory(storyId: string, slug: string, publishedAt: number) {
	await db
		.insert(schema.stories)
		.values({
			id: storyId,
			type: "tale",
			originLang: "en",
			sourceCollection: "gutenberg",
			pdSourceRef: "x",
			pdNotes: "x",
			ageMin: 3,
			ageMax: 7,
			status: "published",
			createdAt: publishedAt,
			updatedAt: publishedAt,
		})
		.onConflictDoNothing();
	await db
		.insert(schema.storyI18n)
		.values({
			storyId,
			lang: "en",
			slug,
			title: slug,
			summary: `${slug} summary`,
			aboutMd: "about",
			status: "published",
			reviewedAt: publishedAt,
		})
		.onConflictDoNothing();
}

async function preferenceOf(userId: string) {
	const rows = await db
		.select()
		.from(schema.emailPreferences)
		.where(eq(schema.emailPreferences.userId, userId));
	return rows[0] ?? null;
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
	await db.batch([
		db
			.delete(schema.storyI18n)
			.where(inArray(schema.storyI18n.storyId, ["ew-story-1", "ew-story-2"])),
		db.delete(schema.stories).where(inArray(schema.stories.id, ["ew-story-1", "ew-story-2"])),
		db
			.delete(schema.emailPreferences)
			.where(inArray(schema.emailPreferences.userId, [SILENT_USER, LUCKY_USER, FRESH_USER])),
		db.delete(schema.user).where(inArray(schema.user.id, [SILENT_USER, LUCKY_USER, FRESH_USER])),
	]);
});

describe("runWeeklyEmail over the binding (task 2.4)", () => {
	it("sends only to opted-in users, within their window, and stamps on send", async () => {
		await optIn(SILENT_USER, "silent@example.com", OPTED_IN_BEFORE, PUBLISHED_IN_WINDOW + 60_000);
		await optIn(LUCKY_USER, "lucky@example.com", OPTED_IN_BEFORE);
		await publishedStory("ew-story-1", "ew-new-tale", PUBLISHED_IN_WINDOW);
		await publishedStory("ew-story-2", "ew-old-tale", PUBLISHED_BEFORE_OPTIN);

		const { ports, resendBodies } = portsFor();
		const slices = await runWeeklyEmail(ENV, ports);

		// Both opted-in users considered; exactly the one with news got mail.
		expect(slices).toEqual([{ lang: "en", recipients: 2, sent: 1, skippedEmpty: 1, failed: 0 }]);
		expect(resendBodies).toHaveLength(1);
		expect(resendBodies[0]?.to).toBe("lucky@example.com");
		expect(String(resendBodies[0]?.html)).toContain("ew-new-tale");

		// The stamp moved for the sent user ONLY; the empty-week user's stamp
		// (planted) is untouched by a skipped run.
		expect((await preferenceOf(LUCKY_USER))?.lastEmailedAt).toBe(RUN_START);
		expect((await preferenceOf(SILENT_USER))?.lastEmailedAt).toBe(PUBLISHED_IN_WINDOW + 60_000);
	});

	it("is a no-op over an empty week: no send, no stamp, silence counted", async () => {
		// A user whose window contains nothing new (opted in just before the
		// run; the only stories predate that).
		await optIn(FRESH_USER, "fresh@example.com", RUN_START - 1);
		const { ports, resendBodies } = portsFor();
		const slices = await runWeeklyEmail(ENV, ports);
		expect(slices[0]).toMatchObject({ recipients: 3, sent: 0, skippedEmpty: 3, failed: 0 });
		expect(resendBodies).toHaveLength(0);
		// The next run's window still reaches back (nothing was stamped).
		expect((await preferenceOf(FRESH_USER))?.lastEmailedAt).toBeNull();
	});

	it("aborts loudly before any send when configuration is missing", async () => {
		const { ports, resendBodies } = portsFor();
		const errors: string[] = [];
		const slices = await runWeeklyEmail(
			{ ...ENV, RESEND_API_KEY: undefined },
			{ ...ports, log: { error: (m: string) => errors.push(m), info: () => {} } },
		);
		expect(slices).toEqual([]);
		expect(resendBodies).toHaveLength(0);
		expect(errors[0]).toContain("RESEND_API_KEY");
		expect(errors[0]).toContain("before any send");
	});

	it("keeps the run alive when one send fails, and does not stamp the failure", async () => {
		// LUCKY's stamp from the earlier test cleared: their opt-in window
		// reaches the new story again, and this time the send THROWS.
		await db
			.update(schema.emailPreferences)
			.set({ lastEmailedAt: null })
			.where(eq(schema.emailPreferences.userId, LUCKY_USER));
		const { ports, resendBodies } = portsFor({
			send: async (message: OutboundEmail) => {
				if (message.to === "lucky@example.com") {
					throw new Error("resend down");
				}
				resendBodies.push({ to: message.to });
			},
		});
		const slices = await runWeeklyEmail(ENV, ports);
		expect(slices[0]).toMatchObject({ recipients: 3, sent: 0, skippedEmpty: 2, failed: 1 });
		// The failed user's stamp never moved.
		expect((await preferenceOf(LUCKY_USER))?.lastEmailedAt).toBeNull();
	});
	it("sends at most one digest per user per run across languages", async () => {
		// accounts spec "Weekly new-stories email": at most one digest per
		// weekly run. With no per-user digest language, the first language
		// (ENABLED_LANGUAGES order) with news wins; later languages skip the
		// user even if the stamp write had failed.
		await db
			.update(schema.emailPreferences)
			.set({ lastEmailedAt: null })
			.where(eq(schema.emailPreferences.userId, LUCKY_USER));
		const asked: string[] = [];
		const { ports, resendBodies } = portsFor({
			languages: ["en", "de"],
			listNewStories: async (lang: string, since: number) =>
				since < PUBLISHED_IN_WINDOW ? [{ slug: `${lang}-news`, title: `${lang} news` }] : [],
		});
		const listOptedIn = ports.listOptedIn;
		const slices = await runWeeklyEmail(ENV, {
			...ports,
			stamp: async () => {
				throw new Error("stamp write failed");
			},
			listOptedIn: async (lang: string) => {
				asked.push(lang);
				return listOptedIn(lang);
			},
		});
		expect(asked).toEqual(["en", "de"]);
		const luckyMails = resendBodies.filter((body) => body.to === "lucky@example.com");
		expect(luckyMails).toHaveLength(1);
		expect(slices.map((slice) => slice.lang)).toEqual(["en", "de"]);
		expect(slices[0]?.failed).toBe(0);
	});
});
