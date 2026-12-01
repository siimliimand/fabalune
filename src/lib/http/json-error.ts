/**
 * The one JSON error response shape every API handler answers with:
 * `{ "error": "<machine-readable message>" }` + `content-type:
 * application/json`. Extra headers (e.g. `retry-after` on a 429) merge in.
 *
 * Free of Next.js/Workers imports: the unit and workers suites import the
 * handlers that use it directly (relative imports only — the in-workerd
 * resolver ignores tsconfig paths).
 */
export function jsonError(
	message: string,
	status: number,
	headers: Record<string, string> = {},
): Response {
	return new Response(JSON.stringify({ error: message }), {
		status,
		headers: { "content-type": "application/json", ...headers },
	});
}
