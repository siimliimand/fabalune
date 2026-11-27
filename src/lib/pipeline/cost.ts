/**
 * Cost math (content-pipeline "Cost tracking and limit"). Money is stored as
 * INTEGER MICRO-DOLLARS — the content schema's convention (add-content-model
 * design decision 4: never a float) — so every helper here works in
 * micro-dollars and converts at the edges only.
 *
 * A batch estimate is compared against the configured limit BEFORE the batch
 * starts: over the limit the pipeline refuses and reports estimate and limit
 * (the spec's scenario), never "starts and hopes".
 */

/** Integer micro-dollars ($1 = 1_000_000). */
export type Micros = number;

export const MICROS_PER_USD = 1_000_000;

export function usdToMicros(usd: number): Micros {
	return Math.round(usd * MICROS_PER_USD);
}

/** Format micro-dollars the way reports show them ($0.042100). */
export function formatMicros(micros: Micros): string {
	return `$${(micros / MICROS_PER_USD).toFixed(6)}`;
}

/** One priced provider request: the pricing module produces these. */
export type PricedRequest = {
	readonly label: string;
	readonly costMicros: Micros;
};

/** Sum a batch's per-request prices into the batch estimate. */
export function estimateBatch(requests: readonly PricedRequest[]): Micros {
	return requests.reduce((sum, request) => sum + Math.max(0, Math.round(request.costMicros)), 0);
}

export type LimitCheck = { ok: true } | { ok: false; estimateMicros: Micros; limitMicros: Micros };

/**
 * The batch gate: refuse BEFORE starting when the estimate exceeds the
 * limit. At equality the batch goes (the limit is a ceiling, not a floor).
 */
export function checkBatchLimit(estimateMicros: Micros, limitMicros: Micros): LimitCheck {
	return estimateMicros > limitMicros ? { ok: false, estimateMicros, limitMicros } : { ok: true };
}

/** The refusal message the CLI prints (estimate AND limit, per the spec). */
export function limitRefusalMessage(check: Exclude<LimitCheck, { ok: true }>): string {
	return `Batch refused: estimated cost ${formatMicros(check.estimateMicros)} exceeds the configured limit ${formatMicros(check.limitMicros)} (PIPELINE_COST_LIMIT_USD).`;
}

/** Add a per-item cost into a running total, keeping the integer invariant. */
export function addCost(total: Micros | null, addition: Micros | null): Micros | null {
	if (addition === null) {
		return total;
	}
	return (total ?? 0) + addition;
}
