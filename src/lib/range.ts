/**
 * Pure `Range` header parsing for the audio stream endpoint (design decision
 * 11). Per RFC 9110 §14 and the RFC 9289 guidance. Kept free of framework and
 * runtime imports so it unit-tests in plain Node and runs unchanged in the
 * Workers runtime.
 *
 * Handler mapping — every caller must translate the parsed result like this:
 *
 * | parsed          | response                                                    |
 * | --------------- | ----------------------------------------------------------- |
 * | `{kind:"none"}` | 200, full body, Content-Length                              |
 * | `{kind:"multi"}`| 200, full body — a multi-range request is answered with the |
 * |                 | whole file, which the HTTP specification permits            |
 * | `{kind:"invalid"}` | ignore the header, 200, full body — an unparseable Range |
 * |                    | header MUST be ignored per the specification             |
 * | `{kind:"range", range}` | 206, Content-Range, Content-Length                  |
 * | `{kind:"unsatisfiable", size}` | 416, Content-Range: bytes *\/<size>           |
 */

/** A resolved byte range: `start` and `end` are inclusive, against the file size. */
export type ByteRange = { start: number; end: number };

/**
 * Outcome of parsing a `Range` header — see the mapping table above for the
 * response each kind maps to.
 */
export type ParsedRange =
	| { kind: "range"; range: ByteRange }
	| { kind: "none" }
	| { kind: "multi" }
	| { kind: "unsatisfiable"; size: number }
	| { kind: "invalid" };

/** An int-range ("start-end" or "start-") or a suffix-range ("-suffix"). */
type RangeSpec = { start: number; end?: number } | { suffix: number };

/**
 * Parse a single range-spec syntactically. Returns null on syntax errors.
 * Numbers are kept unbounded here; satisfiability is checked against the
 * size afterwards.
 */
function parseSpec(spec: string): RangeSpec | null {
	const suffixMatch = /^-(\d+)$/.exec(spec);
	if (suffixMatch !== null) {
		return { suffix: Number(suffixMatch[1]) };
	}
	const rangeMatch = /^(\d+)-(\d*)$/.exec(spec);
	if (rangeMatch === null) {
		return null;
	}
	const end = rangeMatch[2];
	return { start: Number(rangeMatch[1]), end: end === "" ? undefined : Number(end) };
}

/**
 * Parse a `Range` header against a representation of `size` bytes.
 *
 * `header` of null/undefined (absent) or empty/whitespace-only → `none`.
 * The unit must be `bytes` (case-insensitive). Each comma-separated spec must
 * be syntactically valid: any malformed spec, an empty spec (e.g. a trailing
 * comma), or a spec with `start > end` makes the whole header `invalid`.
 * More than one spec → `multi` (the handler serves the whole file). A single
 * spec is resolved against `size`:
 *
 * - "start-end": end clamped to size-1; start >= size → unsatisfiable.
 * - "start-":    start..size-1; start >= size → unsatisfiable.
 * - "-suffix":   last N bytes. N = 0 → unsatisfiable (RFC 9110 §14.1.2: a
 *   zero suffix-length matches nothing). N > size → the whole file
 *   (0..size-1): per RFC 9110 §14.1.2, a suffix longer than the
 *   representation yields the entire representation — kept as a 206-range
 *   covering all bytes, not a 200.
 *
 * Fail-safe for an empty representation (size <= 0): every range is
 * unsatisfiable — no byte exists to satisfy any spec. In practice
 * `audio_assets.bytes` is never 0 for a ready asset, so this only guards
 * against degenerate input.
 */
export function parseRangeHeader(header: string | null | undefined, size: number): ParsedRange {
	if (header === null || header === undefined || header.trim() === "") {
		return { kind: "none" };
	}
	const separator = header.indexOf("=");
	if (separator === -1) {
		return { kind: "invalid" };
	}
	const unit = header.slice(0, separator).trim();
	if (unit.toLowerCase() !== "bytes") {
		return { kind: "invalid" };
	}
	const specs = header.slice(separator + 1).split(",");
	const parsed: RangeSpec[] = [];
	for (const rawSpec of specs) {
		const spec = rawSpec.trim();
		// An empty spec ("bytes=", "bytes=0-1,") is a syntax error, not "no range".
		if (spec === "") {
			return { kind: "invalid" };
		}
		const single = parseSpec(spec);
		if (
			single === null ||
			("start" in single && single.end !== undefined && single.start > single.end)
		) {
			return { kind: "invalid" };
		}
		parsed.push(single);
	}
	if (parsed.length > 1) {
		// Multi-range: the handler answers with the whole file (decision 11).
		return { kind: "multi" };
	}
	const spec = parsed[0];
	if ("suffix" in spec) {
		if (spec.suffix === 0 || size <= 0) {
			return { kind: "unsatisfiable", size };
		}
		return { kind: "range", range: { start: Math.max(0, size - spec.suffix), end: size - 1 } };
	}
	if (spec.start >= size) {
		return { kind: "unsatisfiable", size };
	}
	return {
		kind: "range",
		range: { start: spec.start, end: Math.min(spec.end ?? size - 1, size - 1) },
	};
}
