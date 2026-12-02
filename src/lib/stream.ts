/**
 * The audio stream handler (design decision 11, task 9.3).
 *
 * `GET|HEAD /api/stream/<assetId>` — the endpoint that serves narrated audio
 * from the private R2 bucket to subscribers, and redirects free chapters to
 * the public bucket's public URL. Same-origin on purpose: the `<audio>`
 * element sends the session cookie, so no token ever appears in a URL.
 *
 * The handler is a plain function of `(request, deps)` so it can be exercised
 * in the Workers runtime without Next.js; the route file
 * (src/app/api/stream/[assetId]/route.ts) only wires the real dependencies in.
 *
 * Status contract (decision 11), evaluated top to bottom — the first match
 * wins, so 404 precedes the free redirect, the free redirect precedes auth,
 * and auth precedes range handling:
 *
 * ```
 *   asset not found, not ready, or its story/
 *   language version not published/beta     → 404 { error: "not found" }
 *   chapter is free                           → 302 Location: <public URL>
 *   free chapter but a malformed r2_key       → 500 { error: "internal error" }
 *   no session                                → 401 { error: "sign in required" }
 *   user over the request-rate limit          → 429 { error: "too many requests" } + Retry-After
 *   not entitled                              → 403 { error: "not entitled" }
 *   Range header unsatisfiable                → 416 Content-Range: bytes *\/<size>
 *   Range header valid                        → 206 Content-Range, Content-Length
 *   no (usable) Range header                  → 200 Content-Length
 * ```
 *
 * Interpretation calls this implementation makes (documented for review):
 * - A single R2 call per request (decision 11): GET uses `get()` (ranged for
 *   a single range, full otherwise); HEAD uses `head()`, which is one call
 *   that confirms existence without transferring bytes — every header value
 *   comes from the database row and the parsed range, exactly as for GET.
 * - "Always" headers (Accept-Ranges, Content-Type, ETag,
 *   Cache-Control: private, max-age=3600) go on the streaming responses
 *   (200/206). A 416 carries only its Content-Range: there is no
 *   representation behind a rejected request to describe, and a 302
 *   redirects to a different origin whose metadata is the target's business.
 * - ETag is `"${asset.id}-v${asset.version}"`: stable across range requests,
 *   changing when the narration is regenerated (a new row with the next
 *   version).
 * - 404 covers "not ready" and, defensively, "ready row but the R2 object is
 *   gone" — a publish inconsistency fails the request the same way a missing
 *   asset does instead of answering with a broken 200.
 * - "No usable Range header" (absent, multi-range, or unparseable) answers
 *   with the whole file at 200, per src/lib/range.ts's mapping table (a
 *   multi-range request may legally be answered with the full body).
 * - The 302 has an empty body: redirect responses carry no payload, the
 *   browser follows Location.
 *
 * The size always comes from `audio_assets.bytes`, never from the R2 object,
 * so Content-Length/Content-Range agree with what the client saw before and
 * no extra R2 metadata call is needed.
 */

// Relative imports: this module runs in the Workers-runtime vitest project,
// whose in-workerd resolver does not apply tsconfig path aliases (unlike the
// node project and `tsc`), so value imports must stay relative — same seam as
// src/lib/billing/process.ts.
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { visibleInMarket } from "../db/queries/content";
import {
	type AudioAsset,
	audioAssets,
	chapterI18n,
	chapters,
	type StoryI18nStatus,
	stories,
	storyI18n,
} from "../db/schema";
import { r2KeySchema } from "./audio/r2-key";
import { isEntitledByAny, isFreeChapter, type SubscriptionForEntitlement } from "./entitlement";
import { jsonError } from "./http/json-error";
import { type ByteRange, parseRangeHeader } from "./range";

/** The Workers rate-limiting binding's shape (simple mode). */
export type StreamLimiter = { limit(input: { key: string }): Promise<{ success: boolean }> };

/** Language-version statuses whose audio is listenable (their pages are viewable). */
const LISTENABLE_VERSION_STATUSES: StoryI18nStatus[] = ["published", "beta"];

/** The dependencies `handleStream` needs; the route file wires the real ones. */
export type StreamDeps = {
	/** Drizzle instance over the request's D1 binding (created per request). */
	db: Db;
	/** The request's better-auth session, or null when signed out. */
	getSession: () => Promise<{ userId: string } | null>;
	/**
	 * Every subscription linked to the signed-in user (empty when none). Access
	 * is granted when any of them is entitled (`isEntitledByAny`).
	 */
	getSubscriptions: (userId: string) => Promise<SubscriptionForEntitlement[]>;
	/** The private bucket — paid audio is streamed from here. */
	privateBucket: R2Bucket;
	/** The public bucket — free chapters redirect to its public URL. */
	publicBucket: R2Bucket;
	/**
	 * Public origin the free-chapter 302 points at (the public bucket's
	 * public URL base, e.g. "https://audio.fabaluna.com"); any trailing
	 * slash is stripped before appending the asset's `r2Key`.
	 */
	publicAudioBaseUrl: string;
	/**
	 * Per-user request-rate limiter (wrangler STREAM_LIMITER; audio-delivery
	 * "Rate limiting"), keyed by the signed-in user's id. Null/absent skips it
	 * — local dev has no bindings, and a missing binding must not silence
	 * paying listeners.
	 */
	limiter?: StreamLimiter | null;
	/** Clock override for tests; defaults to `Date.now()`. */
	now?: number;
};

/**
 * Serve one audio asset. See the module comment for the full contract.
 */
export async function handleStream(
	request: Request,
	assetId: string,
	deps: StreamDeps,
): Promise<Response> {
	const isHead = request.method === "HEAD";
	const now = deps.now ?? Date.now();

	// One joined query carries everything: the asset row (r2Key, bytes,
	// version, contentType, status) and the chapter/story the entitlement
	// rules decide on (decision 11: entitlement needs story + chapter anyway).
	// Publication is part of the lookup: only a published story whose
	// language version is viewable (published, or beta — beta pages are
	// public but noindex) streams; drafts answer 404 like a missing asset, so
	// an entitled user cannot fetch unreviewed audio by its id
	// (harden-review-findings 1.3).
	const [row] = await deps.db
		.select({ asset: audioAssets, chapter: chapters, story: stories })
		.from(audioAssets)
		.innerJoin(chapterI18n, eq(chapterI18n.id, audioAssets.chapterI18nId))
		.innerJoin(chapters, eq(chapters.id, chapterI18n.chapterId))
		.innerJoin(stories, eq(stories.id, chapters.storyId))
		.innerJoin(
			storyI18n,
			and(eq(storyI18n.storyId, stories.id), eq(storyI18n.lang, chapterI18n.lang)),
		)
		.where(
			and(
				eq(audioAssets.id, assetId),
				eq(stories.status, "published"),
				inArray(storyI18n.status, LISTENABLE_VERSION_STATUSES),
				// Defense in depth: a market restriction recorded after
				// publication stops the audio too, in the chapter's language.
				visibleInMarket(chapterI18n.lang, now),
			),
		);

	if (row === undefined || row.asset.status !== "ready") {
		return jsonError("not found", 404);
	}

	if (isFreeChapter(row.story, row.chapter)) {
		// The redirect target is built from attacker-reachable database data:
		// validate the key before it becomes a Location (design decision 7,
		// add-content-model task 1.3), so a corrupt key can never turn this
		// endpoint into a cross-origin redirect. Fail loud and local instead.
		const parsedKey = r2KeySchema.safeParse(row.asset.r2Key);
		if (!parsedKey.success) {
			console.error(
				`stream: asset ${row.asset.id} has a malformed r2_key ` +
					`${JSON.stringify(row.asset.r2Key)}: ${parsedKey.error.issues[0]?.message}`,
			);
			return jsonError("internal error", 500);
		}
		// Free precedes auth (the decision-11 table lists the redirect above
		// 401/403): signed-out visitors stream free chapters too, so the
		// <audio> element never needs a session for them.
		const base = deps.publicAudioBaseUrl.replace(/\/$/, "");
		return new Response(null, {
			status: 302,
			headers: { Location: `${base}/${parsedKey.data}` },
		});
	}

	const session = await deps.getSession();
	if (session === null) {
		return jsonError("sign in required", 401);
	}

	// After auth, before any further database or R2 work: a scripted bulk
	// download is stopped here, per user, whether or not it is entitled.
	if (deps.limiter) {
		const { success } = await deps.limiter.limit({ key: session.userId });
		if (!success) {
			return jsonError("too many requests", 429, { "Retry-After": "60" });
		}
	}

	const subscriptions = await deps.getSubscriptions(session.userId);
	if (!isEntitledByAny(subscriptions, now)) {
		return jsonError("not entitled", 403);
	}

	const asset = row.asset;
	const size = asset.bytes;
	const parsed = parseRangeHeader(request.headers.get("range"), size);

	if (parsed.kind === "unsatisfiable") {
		return new Response(null, {
			status: 416,
			headers: { "Content-Range": `bytes */${size}` },
		});
	}

	// "range" → 206; none/multi/invalid → null → 200 with the full body
	// (src/lib/range.ts's mapping table).
	const range = parsed.kind === "range" ? parsed.range : null;
	const headers = streamingHeaders(asset, range, size);

	if (isHead) {
		// This request's single R2 call: existence only, no bytes. The status
		// and headers mirror what GET would answer (200 full / 206 ranged).
		const object = await deps.privateBucket.head(asset.r2Key);
		if (object === null) {
			return jsonError("not found", 404);
		}
		return new Response(null, { status: range === null ? 200 : 206, headers });
	}

	const object = range
		? await deps.privateBucket.get(asset.r2Key, {
				range: { offset: range.start, length: range.end - range.start + 1 },
			})
		: await deps.privateBucket.get(asset.r2Key);
	if (object === null) {
		// Ready row, missing object (e.g. the pipeline moved it): the same
		// answer as a missing asset — see the module comment.
		return jsonError("not found", 404);
	}
	// The R2 body streams through as-is; nothing is buffered (decision 11).
	return new Response(object.body, { status: range === null ? 200 : 206, headers });
}

/**
 * The decision-11 "always" headers plus Content-Length/Content-Range.
 * - 206: `Content-Range: bytes <start>-<end>/<size>`, `Content-Length` = the
 *   range length.
 * - 200: `Content-Length` = the full size from `audio_assets.bytes` (without
 *   an explicit length the runtime cannot derive it from a stream body).
 */
function streamingHeaders(asset: AudioAsset, range: ByteRange | null, size: number): HeadersInit {
	const headers: Record<string, string> = {
		"Accept-Ranges": "bytes",
		"Content-Type": asset.contentType,
		ETag: `"${asset.id}-v${asset.version}"`,
		"Cache-Control": "private, max-age=3600",
	};
	if (range === null) {
		headers["Content-Length"] = String(size);
	} else {
		headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
		headers["Content-Length"] = String(range.end - range.start + 1);
	}
	return headers;
}
