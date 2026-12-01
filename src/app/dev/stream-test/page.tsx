/**
 * Dev fixture for the paid audio stream (task 9.5).
 *
 * The page itself is viewable signed out — authorization is enforced at the
 * stream endpoint, never here: each /api/stream/[assetId] request gets 401
 * when signed out, 403 for a signed-in session without an entitled
 * subscription, and 302 (redirect to the public bucket) for a free asset.
 * This page exists so a real browser or device can exercise those paths
 * (tasks 9.6, 12.1, 12.2); its media requests are same-origin /api/stream
 * URLs, covered by the CSP `media-src 'self'` in next.config.ts.
 *
 * A static top-level segment (not under [lang]), so no language guard applies.
 */

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { and, asc, eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDbAsync } from "@/db/client";
import { audioAssets, chapterI18n, chapters, stories, storyI18n } from "@/db/schema";
import { devSurfaceEnabled } from "@/lib/auth/dev-surface";

// A dev fixture must show the live database: the seed script is re-run freely
// during the spike, and the default prerendering would bake whatever the
// build-time D1 happened to contain (or fail the build when it contains
// nothing). getDbAsync is used regardless of this flag, as everywhere pages
// render outside a request context.
export const dynamic = "force-dynamic";

/** Seed slugs written by scripts/seed.ts (idempotent, fixed ids). */
const TALE_SLUG = "seed-the-three-little-pigs";
const BOOK_SLUG = "seed-the-wonderful-wizard-of-oz";

const LANG = "en";
const AUDIO_READY = "ready";

/** One playable case: the stream URL plus the chapter title to label it with. */
type StreamTestCase = {
	label: string;
	assetId: string | null;
	chapterTitle: string | null;
};

/** Query row: one ready audio asset plus the fields the labels need. */
type StreamTestRow = {
	assetId: string;
	version: number;
	chapterI18nId: string;
	chapterTitle: string;
	chapterNumber: number;
	slug: string;
};

/**
 * All `ready` audio assets of the seed stories' English chapters, joined
 * audio_assets → chapter_i18n → chapters → stories → story_i18n (the slug
 * lives in story_i18n, so it is the last hop). The seed book's chapter 3 also
 * matches the filters; the page picks only the three cases it exercises.
 *
 * Returns null when the query itself fails (e.g. migrations not applied):
 * the page renders a hint instead of throwing — it is a dev tool.
 */
async function fetchSeedRows(): Promise<StreamTestRow[] | null> {
	try {
		const db = await getDbAsync();
		const rows = await db
			.select({
				assetId: audioAssets.id,
				version: audioAssets.version,
				chapterI18nId: chapterI18n.id,
				chapterTitle: chapterI18n.title,
				chapterNumber: chapters.number,
				slug: storyI18n.slug,
			})
			.from(audioAssets)
			.innerJoin(chapterI18n, eq(chapterI18n.id, audioAssets.chapterI18nId))
			.innerJoin(chapters, eq(chapters.id, chapterI18n.chapterId))
			.innerJoin(stories, eq(stories.id, chapters.storyId))
			.innerJoin(storyI18n, and(eq(storyI18n.storyId, stories.id), eq(storyI18n.lang, LANG)))
			.where(
				and(
					eq(chapterI18n.lang, LANG),
					eq(audioAssets.status, AUDIO_READY),
					inArray(storyI18n.slug, [TALE_SLUG, BOOK_SLUG]),
				),
			)
			// Deterministic display order: tale chapter first, then the book's
			// chapters by number; version ascending so the newest-ready pick below
			// keeps each chapter at its first position.
			.orderBy(asc(storyI18n.slug), asc(chapters.number), asc(audioAssets.version));

		// Regenerating narration inserts a new row with the next version; keep the
		// newest ready one per chapter language version (mirrors fetchStoryPage in
		// src/lib/stories.ts).
		const newestByChapterI18nId = new Map<string, StreamTestRow>();
		for (const row of rows) {
			const current = newestByChapterI18nId.get(row.chapterI18nId);
			if (!current || row.version > current.version) {
				newestByChapterI18nId.set(row.chapterI18nId, row);
			}
		}
		return [...newestByChapterI18nId.values()];
	} catch {
		// Database unreachable or migrations missing — the page still renders.
		return null;
	}
}

/** The newest asset for one case: a tale's or book's chapter by number. */
function pickAsset(rows: StreamTestRow[] | null, slug: string, chapterNumber: number) {
	return rows?.find((row) => row.slug === slug && row.chapterNumber === chapterNumber) ?? null;
}

function toCase(label: string, row: StreamTestRow | null): StreamTestCase {
	return {
		label,
		assetId: row?.assetId ?? null,
		chapterTitle: row?.chapterTitle ?? null,
	};
}

/** One audio player for a seed asset. */
function AudioPlayer({ assetId }: { assetId: string }) {
	return (
		// preload="none": the seed files are 12-minute MP3s (~7 MB each) — fetch
		// nothing on page load, only when the tester presses play. No caption
		// track: the files are 12 minutes of generated silence, and the fixture
		// stays minimal per task 9.5.
		// biome-ignore lint/a11y/useMediaCaption: no captions for generated silence
		<audio controls preload="none" src={`/api/stream/${assetId}`}>
			Your browser does not support the audio element.
		</audio>
	);
}

export default async function StreamTestPage() {
	// Not reachable in production (harden-review-findings 2.6).
	const { env } = await getCloudflareContext({ async: true });
	if (!devSurfaceEnabled(env)) {
		notFound();
	}
	const rows = await fetchSeedRows();
	// A tale's single chapter is free by the type rule; a book's chapters
	// 1..free_chapters are free (the seed book keeps the default of 1), so its
	// chapter 2 stands in for paid audio.
	const cases = [
		toCase("Free tale", pickAsset(rows, TALE_SLUG, 1)),
		toCase("Free chapter", pickAsset(rows, BOOK_SLUG, 1)),
		toCase("Paid chapter (requires an entitled subscription)", pickAsset(rows, BOOK_SLUG, 2)),
	];
	const hasAnyAsset = cases.some((testCase) => testCase.assetId !== null);

	return (
		<main>
			<h1>Stream test</h1>
			<p>
				Dev fixture for the audio stream endpoint. The page is viewable signed out; each stream
				request below is authorized at the endpoint — free assets redirect, paid assets need a
				signed-in, entitled session (401 signed out, 403 otherwise).
			</p>
			{!hasAnyAsset ? (
				<p>
					No seed audio rows found for this environment. Run{" "}
					<code>pnpm exec tsx scripts/seed.ts --local</code> (or <code>--staging</code>) to create
					the published seed stories and their ready audio assets, then reload.
				</p>
			) : (
				cases.map((testCase) => (
					<section key={testCase.label}>
						<h2>{testCase.label}</h2>
						{testCase.assetId === null ? (
							<p>Seed rows for this case are missing (skipped).</p>
						) : (
							<>
								<p>{testCase.chapterTitle}</p>
								<AudioPlayer assetId={testCase.assetId} />
							</>
						)}
					</section>
				))
			)}
		</main>
	);
}
