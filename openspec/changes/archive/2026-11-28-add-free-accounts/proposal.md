## Why

Accounts are the product's memory: favorites and resume-across-devices are the free tier's stated value (site plan §2: "with a free account, favorites and resume-across-devices"), and accounts must exist before the weekly email (C12) and checkout (C14) can attach to a user. C11 is next per plan §10 (depends on C06, complete; 4 days). Stage 0 proved the auth mechanics — magic link, Google, session rows, allowlist refusal — behind a dev-only page; §9.2 names `add-free-accounts` the change that completes `accounts`, and it implements `player`'s only unimplemented scenario (signed-in resume on another device). Nothing user-facing exists yet: no sign-in surface, no account area, no favorites, no server-side progress.

## What Changes

- **Production sign-in UI** (per language): `/<lang>/signin` with the localized magic-link form and Google button, replacing the spike's untranslated `/signin` page (removed; e2e updated). The verify callback lands on `/{lang}/account`. The language-tree header gains an always-present Account link — per-user state stays out of ISR-cached HTML.
- **Abuse protection** (the accounts baseline implemented): Cloudflare's Workers rate-limiting binding `AUTH_LIMITER` guards the auth endpoints (per-IP, POSTs only), and Turnstile protects the sign-in forms — the widget token is verified server-side before better-auth sees a send, so no email goes out without a challenge. Fail-closed: staging/production refuse sends without a configured secret; dev/preview keep their relaxations (the established `NEXTJS_ENV` pattern). Dev, e2e and staging use Cloudflare's documented always-pass dummy key pair until C13 provisions real keys for production.
- **Favorites**: `favorites` table + toggle endpoint + a client heart on story and book pages (ISR pages stay ISR — initial state is fetched client-side; anonymous clicks link to sign-in with a return path) + the favorites list in the account area with best-available-version links.
- **Resume across devices**: `progress` table keyed by chapter language-version, save/load endpoints session-gated, and a pure sync module that lets the player prefer the newer of the device-local and server positions. Signed-in play persists across devices; anonymous behavior is exactly today's device-local store.
- **Account deletion**: a session-gated endpoint that refuses while a subscription is active (cancel-first message; the portal arrives with C14), then wipes every row keyed by the user in one transaction — sessions, provider accounts, favorites, progress, user-day aggregates, verification rows, the user row — nulls the user id on raw listen events (identity gone, aggregates stay), and signs the user out.
- **Storage** (migration, additive): `favorites`, `progress`, `email_preferences` per the plan's migration table row — `email_preferences` is created here but stays unused until C12 wires the opt-in.
- **Account area**: `/<lang>/account` (dynamic, noindex): favorites, sign out, delete account; signed-out visitors are asked to sign in. The crawler policy's disallow list learns the language-prefixed private paths.

## Capabilities

- `accounts`: **ADDED** "Account area" — the per-language account address contract (stable address, signed-out visitors prompted to sign in, favorites/sign-out/deletion reachable). The eight baseline requirements are implemented unchanged, so they need no deltas.
- `player`: the signed-in half of the baseline "Resume" requirement is implemented unchanged (no delta). Completion notes per §9.2, amended in design: `accounts`' "Opt-in email" requirement completes with C12 (opt-in UI, sending and the unsubscribe link are C12's row), and `player`'s "Installable with offline episodes" completes with C15 (offline episodes for subscribers are C15's row).

## Impact

- Code: one additive migration; endpoints `/api/favorites`, `/api/progress`, `/api/account/delete`; the auth route wrapper (rate limit + Turnstile gate); the moved sign-in page, the account page, a heart component, player progress-sync wiring, header link; crawler-policy disallow refinement. Tests at all three levels, including a two-context cross-device resume e2e. `wrangler.jsonc` gains the `ratelimits` binding (restated per environment) and `pnpm cf-typegen` regenerates.
- Behaviour: bundle grows by the Turnstile loader, heart and sync modules (budget re-checked); story pages remain ISR-cached; staging and production Workers each gain the rate-limit binding.
- Owner track: runbook accounts section — real Turnstile keys for production and removing the sign-up allowlist are C13 launch steps; Google callback URIs for the custom domains remain the pending console task noted since 2026-11-27.
- Untouched: opt-in email UI/sending/unsubscribe (C12), checkout and portal (C14), offline episodes (C15), listening stats on the account page (site-plan ambition, not this change's §10 row).
