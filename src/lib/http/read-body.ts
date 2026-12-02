/**
 * Read a request body as text with a hard size cap, so an oversized or
 * hostile body is never buffered whole. Checks `Content-Length` first, then
 * counts while streaming (the header may be absent or wrong). Returns null
 * when the body exceeds `maxBytes`.
 *
 * Free of Next.js/Workers imports (relative-import rule for workerd tests).
 */
export async function readBodyCapped(request: Request, maxBytes: number): Promise<string | null> {
	const declared = Number(request.headers.get("content-length"));
	if (Number.isFinite(declared) && declared > maxBytes) {
		return null;
	}
	if (request.body === null) {
		return "";
	}
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) {
			break;
		}
		total += value.byteLength;
		if (total > maxBytes) {
			await reader.cancel().catch(() => {});
			return null;
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder().decode(bytes);
}
