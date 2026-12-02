import { beforeEach, describe, expect, it, vi } from "vitest";

// The route with the cache functions and the Cloudflare context mocked: the
// route must pick the stale-while-revalidate profile by default and the
// immediate-expiry profile when the body asks for it.
const revalidateTag = vi.fn();
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidateTag, revalidatePath }));
vi.mock("@opennextjs/cloudflare", () => ({
	getCloudflareContext: () => ({ env: { REVALIDATE_TOKEN: "tok" } }),
}));

const { POST } = await import("../../src/app/api/admin/revalidate/route");

function call(body: unknown, token = "tok"): Promise<Response> {
	return POST(
		new Request("https://x.test/api/admin/revalidate", {
			method: "POST",
			headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
			body: JSON.stringify(body),
		}),
	);
}

beforeEach(() => {
	revalidateTag.mockReset();
	revalidatePath.mockReset();
});

describe("POST /api/admin/revalidate", () => {
	it("401 with a wrong token and touches no cache", async () => {
		const response = await call({ tags: ["a"] }, "nope");
		expect(response.status).toBe(401);
		expect(await response.json()).toEqual({ error: "unauthorized" });
		expect(revalidateTag).not.toHaveBeenCalled();
	});

	it("uses stale-while-revalidate (max) by default", async () => {
		const response = await call({ tags: ["a", "b"], paths: ["/en"] });
		expect(response.status).toBe(200);
		expect(revalidateTag).toHaveBeenCalledWith("a", "max");
		expect(revalidateTag).toHaveBeenCalledWith("b", "max");
		expect(revalidatePath).toHaveBeenCalledWith("/en");
	});

	it("expires immediately when expire is true", async () => {
		const response = await call({ tags: ["a"], expire: true });
		expect(response.status).toBe(200);
		expect(revalidateTag).toHaveBeenCalledExactlyOnceWith("a", { expire: 0 });
	});

	it("400 on an invalid body", async () => {
		const response = await call({ tags: ["a"], expire: "yes" });
		expect(response.status).toBe(400);
		expect(revalidateTag).not.toHaveBeenCalled();
	});
});
