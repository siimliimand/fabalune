import { expect, type Page } from "@playwright/test";

/**
 * Wait for the sign-in form's Turnstile widget to issue its token before
 * submitting. Local/CI builds carry Cloudflare's always-pass dummy site key,
 * which still needs a moment to render and inject its token (the form names the field `turnstileToken` via data-response-field-name);
 * since the form refuses to POST without a token (commit bb549a1 — it asks
 * the visitor to complete the check instead), clicking earlier fails.
 * A build without a site key renders no widget: nothing to wait for.
 */
export async function waitForTurnstileToken(page: Page): Promise<void> {
	if ((await page.locator(".cf-turnstile").count()) === 0) {
		return;
	}
	await expect(page.locator('input[name="turnstileToken"]')).toHaveValue(/.+/, {
		timeout: 15_000,
	});
}
