import type { BillingProvider } from "./types";

/**
 * Registry of billing providers (design decision 10). Deliberately tiny:
 * adapters self-register at module load, and the webhook route dispatches
 * through the factory map by the `[provider]` path segment.
 *
 * **The secret seam.** The decision-10 interface is `verifyWebhook(rawBody,
 * headers)`, but on the Workers runtime the environment — and with it
 * `PADDLE_WEBHOOK_SECRET` — only exists inside a request. An instance
 * therefore cannot fetch its own secret from `env`. Two registration kinds
 * resolve this:
 *
 * - **Instance** ({@link registerBillingProvider} / {@link getBillingProvider}):
 *   the module-load registration of each adapter, built without a secret. Its
 *   verification always fails closed. No production request path consumes it —
 *   request-scoped construction goes through the factory map below — but
 *   instances stay registered so tests (and future sync contexts, where no
 *   request environment exists) can fetch the canonical adapter.
 * - **Factory** ({@link registerBillingProviderFactory} /
 *   {@link createBillingProvider}): builds a fresh provider per request with
 *   that request's environment secret:
 *
 *   ```ts
 *   const provider = createBillingProvider("paddle", { secret: env.PADDLE_WEBHOOK_SECRET });
 *   if (provider === undefined) return new Response(null, { status: 404 });
 *   ```
 *
 * This module imports no adapter (that would be a cycle, since adapters import
 * the registry to self-register). Whoever fetches a registered instance — a
 * test, or a future sync context — must import the adapter module for its side
 * effect; importing the adapter directly — as the webhook route does for its
 * per-request secret — is enough.
 */

/**
 * Builds a provider instance bound to a request's configuration. `opts` is
 * optional so registries can also serve secret-less (fail-closed) instances.
 */
export type BillingProviderFactory = (opts?: { secret?: string }) => BillingProvider;

const providers = new Map<string, BillingProvider>();
const factories = new Map<string, BillingProviderFactory>();

/** Registers a fixed provider instance under its own `id`. */
export function registerBillingProvider(provider: BillingProvider): void {
	providers.set(provider.id, provider);
}

/** Registers the factory behind {@link createBillingProvider} for `id`. */
export function registerBillingProviderFactory(id: string, factory: BillingProviderFactory): void {
	factories.set(id, factory);
}

/**
 * Returns the canonical instance registered for `id`, or `undefined` for an
 * unknown provider. For request-scoped construction use
 * {@link createBillingProvider} — instances carry no secret and fail closed.
 */
export function getBillingProvider(id: string): BillingProvider | undefined {
	return providers.get(id);
}

/**
 * Builds a provider for `id` bound to the caller's configuration — the webhook
 * route's entry point, since Workers secrets arrive per request. Returns
 * `undefined` when no factory is registered under `id`, which the route turns
 * into a 404. Note that factories only exist once the adapter module has been
 * loaded (see the module comment).
 */
export function createBillingProvider(
	id: string,
	opts: { secret?: string } = {},
): BillingProvider | undefined {
	return factories.get(id)?.(opts);
}
