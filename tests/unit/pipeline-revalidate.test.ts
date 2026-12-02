import { afterEach, describe, expect, it, vi } from "vitest";
import { revalidate } from "../../pipeline/io/revalidate";

const config = { siteOrigin: "https://s.test", revalidateToken: "t" };

function stubFetch() {
	const fetchMock = vi.fn(
		async (_url: string, init: { body: string }) =>
			new Response(JSON.stringify({ revalidated: true, ...JSON.parse(init.body) }), {
				status: 200,
			}),
	);
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("pipeline revalidate client", () => {
	it("omits the expire flag on an ordinary publish", async () => {
		const fetchMock = stubFetch();
		await revalidate(config, { tags: ["a"], paths: [] });
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ tags: ["a"], paths: [] });
	});

	it("sends expire: true for an unpublish/takedown", async () => {
		const fetchMock = stubFetch();
		await revalidate(config, { tags: ["a"], paths: ["/en"], expire: true });
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
			tags: ["a"],
			paths: ["/en"],
			expire: true,
		});
	});
});
