/**
 * Task 5.5: end-to-end proof of the ISR + on-demand revalidation flow.
 *
 * One serial flow against the OpenNext preview Worker (playwright.config.ts
 * webServer: `pnpm preview`, port 8787):
 *
 *   1. insert a fresh published story into local D1 (via wrangler, same
 *      .wrangler/state/v3 the preview server reads, so the server sees it);
 *   2. the story page renders from that database row;
 *   3. a direct D1 UPDATE is NOT visible (ISR cache hit — the proof that the
 *      page is cached, not rendered per request);
 *   4. POST /api/admin/revalidate with the bearer token asks the Worker to
 *      purge tags `story:<id>` / `lang:en` and the page path — the fresh
 *      content then becomes visible;
 *   5. the endpoint returns 401 without (or with a wrong) bearer token.
 *
 * Behavioural notes baked into the design (Next 16.4 docs + OpenNext source):
 *   - `revalidateTag(tag, "max")` uses stale-while-revalidate: per the Next.js
 *     docs, "users receive stale content while fresh data loads in the
 *     background" and "a revalidation is triggered by a request, not by the
 *     revalidateTag call". So the FIRST request after the revalidation POST may
 *     still serve the stale page — the test polls instead of asserting
 *     freshness on the first post-revalidation request.
 *   - The first-ever request of an ISR page is a synchronous (blocking)
 *     regeneration; retries are still allowed for robustness.
 *   - The preview run rebuilds the Worker from the current tree, but
 *     `reuseExistingServer` would happily reuse a stale workerd on 8787 —
 *     make sure the port is free before starting this suite.
 *
 * Rerun safety: the slug is derived from a per-run timestamp (ids are fresh
 * ULIDs from the shared src/lib/ulid.ts helper), and beforeAll first deletes
 * any leftover rows from crashed runs whose slug lives in the `e2e-reval-`
 * namespace.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { newUlid } from "../src/lib/ulid";

const REPO_ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const WRANGLER_BIN = join(REPO_ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const D1_DATABASE = "fabaluna-db";

// ---------------------------------------------------------------------------
// Run-unique test data
// ---------------------------------------------------------------------------

const RUN_TS = Date.now();
const RUN_SUFFIX = RUN_TS.toString(36);

// Shared ULID helper (add-content-model decision 6): fresh random ids per run,
// unique within the run on 80 random bits. Rerun safety does not depend on the
// ids anyway — beforeAll cleans up by the run-unique slug namespace below.
const STORY_ID = newUlid(RUN_TS);
const CHAPTER_ID = newUlid(RUN_TS);
const CHAPTER_I18N_ID = newUlid(RUN_TS);

const SLUG = `e2e-reval-${RUN_SUFFIX}`;
const STORY_PATH = `/en/stories/${SLUG}`;
const STORY_TAGS = [`story:${STORY_ID}`, "lang:en"];

const OLD_TITLE = "The E2E Revalidation Tale";
const NEW_TITLE = "The E2E Revalidation Tale, Second Edition";
const CHAPTER_TITLE = "Chapter 1: The Cache That Waited";
const OLD_TEXT =
	"OLD-MARKER: the first rendering of this story stays cached until its tags are revalidated.";
const NEW_TEXT =
	"NEW-MARKER: this paragraph only appears after story and lang tags have been revalidated.";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Single-quote escaping for SQL string literals (same rule as scripts/seed.ts). */
function sqlString(value: string): string {
	return `'${value.replaceAll("'", "''")}'`;
}

type D1Result = { results: Array<Record<string, unknown>>; success: boolean };

/**
 * Run one or more ';'-separated statements against the LOCAL D1 database via
 * the repo-local wrangler bin (no global wrangler assumed). Flag names
 * verified against `wrangler d1 execute --help` (wrangler 4.168.0):
 * --command accepts multiple queries separated by ';', --json prints pure
 * JSON on stdout, --local targets the .wrangler/state/v3 emulation that the
 * preview server also reads, -y answers prompts.
 */
function d1(statements: string): Array<D1Result> {
	const stdout = execFileSync(
		process.execPath,
		[
			WRANGLER_BIN,
			"d1",
			"execute",
			D1_DATABASE,
			"--local",
			"-y",
			"--json",
			"--command",
			statements,
		],
		{ cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 60_000 },
	);
	const parsed = JSON.parse(stdout) as Array<D1Result & { error?: unknown }>;
	if (!Array.isArray(parsed) || parsed.some((entry) => !entry.success)) {
		throw new Error(`D1 statement failed: ${JSON.stringify(parsed)}`);
	}
	return parsed;
}

/** Scalar SELECT helper: run one statement and return the first result value. */
function d1Scalar(sql: string): unknown {
	const [entry] = d1(sql);
	const [row] = entry.results;
	return row?.[Object.keys(row ?? { v: null })[0]] ?? null;
}

/** Read REVALIDATE_TOKEN from .dev.vars instead of hardcoding it. */
function readRevalidateToken(): string {
	try {
		const text = readFileSync(join(REPO_ROOT, ".dev.vars"), "utf8");
		const line = text
			.split("\n")
			.find((candidate) => candidate.trim().startsWith("REVALIDATE_TOKEN="));
		const value = line
			?.slice(line.indexOf("=") + 1)
			.trim()
			.replace(/^["']|["']$/g, "");
		if (value) {
			return value;
		}
	} catch {
		// .dev.vars is local-only; the documented literal below is the fallback.
	}
	return "dev-revalidate-token";
}

const REVALIDATE_TOKEN = readRevalidateToken();

test.describe.configure({ mode: "serial" });

// ---------------------------------------------------------------------------
// Fixture: one published story (stories + story_i18n + chapters + chapter_i18n)
// ---------------------------------------------------------------------------

test.beforeAll(() => {
	// Column lists match drizzle/0000_quick_galactus.sql exactly. free_chapters
	// is omitted so the DEFAULT (1) applies.
	d1(
		[
			// cleanup from crashed runs, child tables first, by the e2e slug namespace
			`DELETE FROM chapter_i18n WHERE chapter_id IN (SELECT id FROM chapters WHERE story_id IN (SELECT story_id FROM story_i18n WHERE slug LIKE 'e2e-reval-%'));`,
			`DELETE FROM chapters WHERE story_id IN (SELECT story_id FROM story_i18n WHERE slug LIKE 'e2e-reval-%');`,
			`DELETE FROM stories WHERE id IN (SELECT story_id FROM story_i18n WHERE slug LIKE 'e2e-reval-%');`,
			`DELETE FROM story_i18n WHERE slug LIKE 'e2e-reval-%';`,
			// fresh fixture, parent tables first
			`INSERT INTO stories (id, type, origin_lang, source_collection, pd_source_ref, pd_notes, age_min, age_max, status, created_at, updated_at) VALUES (${sqlString(STORY_ID)}, 'tale', 'en', 'e2e', 'e2e:placeholder', 'e2e', 3, 7, 'published', ${RUN_TS}, ${RUN_TS});`,
			`INSERT INTO story_i18n (story_id, lang, slug, title, summary, about_md, status, reviewed_by, reviewed_at) VALUES (${sqlString(STORY_ID)}, 'en', ${sqlString(SLUG)}, ${sqlString(OLD_TITLE)}, 'E2E fixture for the on-demand revalidation flow (task 5.5).', 'Inserted by e2e/revalidate.spec.ts so the ISR flow has content to serve.', 'published', 'e2e', ${RUN_TS});`,
			`INSERT INTO chapters (id, story_id, number) VALUES (${sqlString(CHAPTER_ID)}, ${sqlString(STORY_ID)}, 1);`,
			`INSERT INTO chapter_i18n (id, chapter_id, lang, title, text_md, status) VALUES (${sqlString(CHAPTER_I18N_ID)}, ${sqlString(CHAPTER_ID)}, 'en', ${sqlString(CHAPTER_TITLE)}, ${sqlString(OLD_TEXT)}, 'published');`,
		].join("\n"),
	);

	// Verify the fixture landed (wrangler --json gives us row counts).
	expect(d1Scalar(`SELECT COUNT(*) FROM stories WHERE id = ${sqlString(STORY_ID)}`)).toBe(1);
	expect(d1Scalar(`SELECT COUNT(*) FROM story_i18n WHERE slug = ${sqlString(SLUG)}`)).toBe(1);
	expect(d1Scalar(`SELECT COUNT(*) FROM chapters WHERE id = ${sqlString(CHAPTER_ID)}`)).toBe(1);
	expect(
		d1Scalar(`SELECT COUNT(*) FROM chapter_i18n WHERE id = ${sqlString(CHAPTER_I18N_ID)}`),
	).toBe(1);
});

test.afterAll(async ({ request }) => {
	// Delete the fixture rows, child tables first, by the fixed per-run ids.
	d1(
		[
			`DELETE FROM chapter_i18n WHERE id = ${sqlString(CHAPTER_I18N_ID)};`,
			`DELETE FROM chapters WHERE id = ${sqlString(CHAPTER_ID)};`,
			`DELETE FROM story_i18n WHERE story_id = ${sqlString(STORY_ID)};`,
			`DELETE FROM stories WHERE id = ${sqlString(STORY_ID)};`,
		].join("\n"),
	);

	// Verify deletion.
	expect(
		d1Scalar(`SELECT COUNT(*) FROM chapter_i18n WHERE id = ${sqlString(CHAPTER_I18N_ID)}`),
	).toBe(0);
	expect(d1Scalar(`SELECT COUNT(*) FROM chapters WHERE id = ${sqlString(CHAPTER_ID)}`)).toBe(0);
	expect(d1Scalar(`SELECT COUNT(*) FROM story_i18n WHERE story_id = ${sqlString(STORY_ID)}`)).toBe(
		0,
	);
	expect(d1Scalar(`SELECT COUNT(*) FROM stories WHERE id = ${sqlString(STORY_ID)}`)).toBe(0);

	// The fixture is a published TALE: while it existed, the listing caches
	// (catalog, home — tonight's story) may have been rendered with it. Purge
	// them now that it is gone, or later suites see a deleted tale as
	// tonight's story (found by refine-bedtime-ritual's home-player test in
	// the device matrix). `lang:en` is on every English listing entry.
	const purge = await request.post("/api/admin/revalidate", {
		headers: { authorization: `Bearer ${REVALIDATE_TOKEN}` },
		data: { tags: ["catalog:en", "lang:en"], paths: ["/en", "/en/stories"] },
	});
	expect(purge.status()).toBe(200);
});

// ---------------------------------------------------------------------------
// The flow
// ---------------------------------------------------------------------------

test("story page renders from the database", async ({ page, request }) => {
	// First-ever request of an ISR page is a synchronous regeneration (the
	// render hits D1), but allow retries anyway — the server may need a moment.
	await expect
		.poll(
			async () => {
				const response = await request.get(STORY_PATH);
				return response.status() === 200 && (await response.text()).includes(OLD_TITLE)
					? "rendered"
					: "pending";
			},
			{ timeout: 15_000, intervals: [500] },
		)
		.toBe("rendered");

	await page.goto(STORY_PATH);
	await expect(page.getByRole("heading", { level: 1, name: OLD_TITLE })).toBeVisible();
	await expect(page.getByText(OLD_TEXT)).toBeVisible();
});

test("database changes stay invisible until revalidation is requested", async ({
	page,
	request,
}) => {
	// 1. Change the database behind the page's back (direct D1 write).
	d1(
		[
			`UPDATE story_i18n SET title = ${sqlString(NEW_TITLE)} WHERE story_id = ${sqlString(STORY_ID)} AND lang = 'en';`,
			`UPDATE chapter_i18n SET text_md = ${sqlString(NEW_TEXT)} WHERE id = ${sqlString(CHAPTER_I18N_ID)};`,
		].join("\n"),
	);
	expect(
		d1Scalar(
			`SELECT title FROM story_i18n WHERE story_id = ${sqlString(STORY_ID)} AND lang = 'en'`,
		),
	).toBe(NEW_TITLE);

	// 2. ISR proof: the cached page STILL serves the old content even though
	//    D1 already has the new title. Several requests to be sure this is a
	//    cache hit, not a race.
	for (let attempt = 0; attempt < 3; attempt++) {
		const response = await request.get(STORY_PATH);
		expect(response.status()).toBe(200);
		expect(await response.text()).toContain(OLD_TITLE);
		expect(await response.text()).not.toContain(NEW_TITLE);
	}
	await page.goto(STORY_PATH);
	await expect(page.getByRole("heading", { level: 1, name: OLD_TITLE })).toBeVisible();
	await expect(page.getByText(NEW_TEXT)).not.toBeVisible();

	// 3. Ask the Worker to revalidate the page's tags and path.
	const response = await request.post("/api/admin/revalidate", {
		headers: { authorization: `Bearer ${REVALIDATE_TOKEN}` },
		data: { tags: STORY_TAGS, paths: [STORY_PATH] },
	});
	expect(response.status()).toBe(200);
	expect(await response.json()).toEqual({
		revalidated: true,
		tags: STORY_TAGS,
		paths: [STORY_PATH],
	});

	// 4. Poll for the fresh content. With `revalidateTag(tag, "max")` the
	//    stale-while-revalidate contract means the first post-revalidation
	//    request may still be served from the stale entry while the fresh
	//    render happens in the background ("users receive stale content while
	//    fresh data loads in the background", "a revalidation is triggered by
	//    a request, not by the revalidateTag call" — Next.js docs). The poll
	//    tolerates any number of stale responses before the fresh one.
	let requestsUntilFresh = 0;
	await expect
		.poll(
			async () => {
				requestsUntilFresh += 1;
				const body = await (await request.get(STORY_PATH)).text();
				return body.includes(NEW_TITLE) && body.includes(NEW_TEXT) ? "fresh" : "stale";
			},
			{ timeout: 30_000, intervals: [500] },
		)
		.toBe("fresh");

	// Documented evidence for the spike report: how many requests SWR needed.
	console.log(
		`[revalidate] fresh content served on post-revalidation request #${requestsUntilFresh}`,
	);

	await page.goto(STORY_PATH);
	await expect(page.getByRole("heading", { level: 1, name: NEW_TITLE })).toBeVisible();
	await expect(page.getByText(NEW_TEXT)).toBeVisible();
});

test("revalidation without a token returns 401", async ({ request }) => {
	// No Authorization header at all.
	const noToken = await request.post("/api/admin/revalidate", {
		data: { tags: STORY_TAGS, paths: [STORY_PATH] },
	});
	expect(noToken.status()).toBe(401);

	// Wrong token.
	const wrongToken = await request.post("/api/admin/revalidate", {
		headers: { authorization: "Bearer not-the-revalidate-token" },
		data: { tags: STORY_TAGS, paths: [STORY_PATH] },
	});
	expect(wrongToken.status()).toBe(401);
});
