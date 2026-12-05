/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import { liveVoiceSample } from "../../src/db/queries/voice-sample";
import * as schema from "../../src/db/schema";
import { voiceSampleR2Key } from "../../src/lib/audio/r2-key";

// The parsed contents of ./drizzle, injected by vitest.config.ts as a
// test-only JSON binding (the content-queries recipe). Every test file gets
// isolated storage, so applying the migrations here is safe.
const migrations = (env as Cloudflare.Env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;
const db = drizzle(env.DB, { schema });

const NOW = 1_796_500_000_000; // fixed ms epoch — the rows' created_at

/**
 * The full provenance chain of one sample: story → chapter → chapter i18n
 * → audio asset → voice sample. The query joins every link of it, so the
 * fixture has to build it whole.
 */
function provenanceChain(suffix: string, lang: string, status = "published") {
	const storyId = `vs-story-${suffix}`;
	const chapterId = `vs-chapter-${suffix}`;
	const chapterI18nId = `vs-ci-${suffix}`;
	const assetId = `vs-asset-${suffix}`;
	return {
		story: {
			id: storyId,
			type: "tale",
			originLang: "en",
			sourceCollection: "gutenberg",
			pdSourceRef: "https://example.com/source",
			pdNotes: "voice-sample test fixture",
			ageMin: 4,
			ageMax: 8,
			freeChapters: 1,
			status: "published",
			createdAt: NOW,
			updatedAt: NOW,
		},
		storyI18n: {
			storyId,
			lang,
			slug: `vs-${suffix}`,
			title: `Tale ${suffix}`,
			summary: "s",
			aboutMd: "a",
			status,
			createdAt: NOW,
			updatedAt: NOW,
		},
		chapter: { id: chapterId, storyId, number: 1 },
		chapterI18n: {
			id: chapterI18nId,
			chapterId,
			lang,
			title: "Chapter",
			textMd: "text",
			status,
		},
		audio: {
			id: assetId,
			chapterI18nId,
			version: 1,
			status: "ready",
			r2Key: `${lang}/vs-${suffix}/ch1-v1.mp3`,
			bytes: 1000,
			durationS: 600,
			contentType: "audio/mpeg",
			// Approved narration — the pipeline refuses to cut from anything else.
			approvedBy: "sandmann",
			approvedAt: NOW,
		},
		assetId,
	};
}

type Chain = ReturnType<typeof provenanceChain>;

async function insertChain(chain: Chain, status: string) {
	await db.insert(schema.stories).values(chain.story);
	await db.insert(schema.storyI18n).values(chain.storyI18n);
	await db.insert(schema.chapters).values(chain.chapter);
	await db.insert(schema.chapterI18n).values(chain.chapterI18n);
	await db.insert(schema.audioAssets).values(chain.audio);
	await db.insert(schema.voiceSamples).values({
		id: `vs-sample-${chain.assetId}`,
		lang: chain.storyI18n.lang,
		sourceAudioAssetId: chain.assetId,
		startMs: 5000,
		endMs: 45000,
		r2Key: voiceSampleR2Key(chain.storyI18n.lang, `vs-sample-${chain.assetId}`),
		bytes: 500,
		durationS: 40,
		lufs: -16.1,
		status,
		approvedBy: status === "draft" ? null : "owner",
		approvedAt: status === "draft" ? null : NOW,
		createdAt: NOW,
	});
}

async function cleanup(suffix: string, lang: string) {
	const chain = provenanceChain(suffix, lang);
	await db.delete(schema.voiceSamples).where(eq(schema.voiceSamples.lang, lang));
	await db.delete(schema.audioAssets).where(eq(schema.audioAssets.id, chain.assetId));
	await db.delete(schema.chapterI18n).where(eq(schema.chapterI18n.id, chain.chapterI18n.id));
	await db.delete(schema.chapters).where(eq(schema.chapters.id, chain.chapter.id));
	await db.delete(schema.storyI18n).where(eq(schema.storyI18n.storyId, chain.story.id));
	await db.delete(schema.stories).where(eq(schema.stories.id, chain.story.id));
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, migrations);
});

describe("liveVoiceSample", () => {
	it("returns null when the language has no sample", async () => {
		await expect(liveVoiceSample(db, "en")).resolves.toBeNull();
	});

	it("ignores a draft sample (only live rows are offered)", async () => {
		await insertChain(provenanceChain("draft-en", "en"), "draft");
		try {
			await expect(liveVoiceSample(db, "en")).resolves.toBeNull();
		} finally {
			await cleanup("draft-en", "en");
		}
	});

	it("returns the live sample with its source tale title in that language", async () => {
		await insertChain(provenanceChain("live-en", "en"), "live");
		try {
			const found = await liveVoiceSample(db, "en");
			expect(found).not.toBeNull();
			expect(found?.sample.id).toBe("vs-sample-vs-asset-live-en");
			expect(found?.sample.status).toBe("live");
			expect(found?.sample.r2Key).toBe("samples/en/vs-sample-vs-asset-live-en.mp3");
			expect(found?.sample.durationS).toBe(40);
			expect(found?.title).toBe("Tale live-en");
		} finally {
			await cleanup("live-en", "en");
		}
	});

	it("resolves the title from the sample's language, not another version's", async () => {
		const chain = provenanceChain("live-de", "de");
		await insertChain(chain, "live");
		try {
			// The English title exists too; the de query must read the de one.
			await db.insert(schema.storyI18n).values({
				...chain.storyI18n,
				lang: "en",
				slug: "vs-live-de-en",
				title: "English title",
			});
			const found = await liveVoiceSample(db, "de");
			expect(found?.title).toBe("Tale live-de");
			await db.delete(schema.storyI18n).where(eq(schema.storyI18n.slug, "vs-live-de-en"));
		} finally {
			await cleanup("live-de", "de");
		}
	});
});

describe("voice_samples one-live-per-language index (add-voice-sample task 1.2)", () => {
	it("rejects a second live row for the same language", async () => {
		await insertChain(provenanceChain("idx-a", "en"), "live");
		const second = provenanceChain("idx-b", "en");
		await db.insert(schema.stories).values(second.story);
		await db.insert(schema.storyI18n).values(second.storyI18n);
		await db.insert(schema.chapters).values(second.chapter);
		await db.insert(schema.chapterI18n).values(second.chapterI18n);
		await db.insert(schema.audioAssets).values(second.audio);
		try {
			await expect(
				db.insert(schema.voiceSamples).values({
					id: "vs-sample-second-en",
					lang: "en",
					sourceAudioAssetId: second.assetId,
					startMs: 0,
					endMs: 30000,
					r2Key: voiceSampleR2Key("en", "vs-sample-second-en"),
					bytes: 400,
					durationS: 30,
					status: "live",
					approvedBy: "owner",
					approvedAt: NOW,
					createdAt: NOW,
				}),
			).rejects.toThrow();
			// A draft alongside the live row is fine — the index is partial.
			await db.insert(schema.voiceSamples).values({
				id: "vs-sample-second-draft",
				lang: "en",
				sourceAudioAssetId: second.assetId,
				startMs: 0,
				endMs: 30000,
				r2Key: voiceSampleR2Key("en", "vs-sample-second-draft"),
				bytes: 400,
				durationS: 30,
				status: "draft",
				createdAt: NOW,
			});
			// And a second language keeps its own live row.
			await insertChain(provenanceChain("idx-de", "de"), "live");
			expect(await liveVoiceSample(db, "en")).not.toBeNull();
			expect(await liveVoiceSample(db, "de")).not.toBeNull();
		} finally {
			await db.delete(schema.voiceSamples).where(eq(schema.voiceSamples.lang, "en"));
			await db.delete(schema.voiceSamples).where(eq(schema.voiceSamples.lang, "de"));
			await cleanup("idx-de", "de");
			for (const chain of [provenanceChain("idx-a", "en"), second]) {
				await db.delete(schema.audioAssets).where(eq(schema.audioAssets.id, chain.assetId));
				await db.delete(schema.chapterI18n).where(eq(schema.chapterI18n.id, chain.chapterI18n.id));
				await db.delete(schema.chapters).where(eq(schema.chapters.id, chain.chapter.id));
				await db.delete(schema.storyI18n).where(eq(schema.storyI18n.storyId, chain.story.id));
				await db.delete(schema.stories).where(eq(schema.stories.id, chain.story.id));
			}
		}
	});
});
