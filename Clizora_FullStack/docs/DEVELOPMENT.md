# Development and production notes

## Database and authentication

Supabase Auth stores credentials and issues access/refresh tokens. The Express server stores those tokens in HTTP-only cookies, validates them through Supabase Auth and reads profile roles from Postgres. All API database operations use the server-only service-role key; do not put that key in browser code or a `VITE_`/`NEXT_PUBLIC_` variable.

Apply the SQL migration before starting the API. It creates profiles, campaigns, submissions and transactions; enables row-level security; and defines database functions for wallet and escrow operations that must commit atomically. The profile trigger prevents public metadata from granting the admin role. Only the bootstrap flow should promote an admin.

Enable Supabase email sign-ups and confirmations. The email confirmation template must send the one-time token (`{{ .Token }}`), not only a magic link, because the UI accepts an OTP code. Configure token expiry and email rate limits in Supabase Auth.

For the first admin, privately set `BOOTSTRAP_ADMIN_EMAIL` and a password of at least 16 characters, then start the server. It creates a confirmed Auth user if needed and promotes the associated profile to admin. Remove the password after startup; do not use a public admin sign-up or commit the secret.

## Main application flow

1. A creator or clipper registers and verifies their email using Supabase Auth.
2. The creator adds demo funds in development. A live product must replace this with a real payment checkout and verified payment webhook.
3. The creator launches a campaign. A Postgres function reserves the wallet budget and records escrow in one transaction.
4. A clipper browses active campaigns, publishes a short clip on a social platform, and submits its URL.
5. The creator approves or rejects the submission. On approval, current views become the starting baseline.
6. A verified count increase can generate a payout at each full 1,000 eligible-view milestone. A database function caps earnings at remaining campaign escrow and updates the ledger atomically.
7. The clipper requests payout. An admin marks it paid after an external/manual transfer, or rejects it and returns the amount to the clipper wallet.

## Social platform analytics

The app accepts YouTube, Instagram and TikTok URLs, but accepting a URL does not grant access to its analytics. Each platform has its own API, app review, account eligibility, OAuth scopes and content ownership rules. Implement and test one provider at a time in `src/services/videoPlatforms.js`.

Provider adapters should validate and normalize URLs, confirm authorized account/token access, retrieve views from the official API, and store the last successful count and fetch time for audit/debugging. Reject stale, missing or unauthorized data; do not substitute random or guessed counts. Call the shared payout engine after a verified view-count update.

The development-only admin test-count endpoint exercises the same payout engine and is disabled in production.

## Payments

A production payment flow needs provider-specific checkout, server-side signature/webhook verification, idempotency keys, payment reconciliation and refund handling. Never trust a client-side success message as proof money was received. Keep provider secrets on the backend.

Demo deposits are simulated and disabled in production. Payout approval only changes the internal ledger state; an actual transfer must be performed and reconciled through a payment provider or controlled payout process.

## Production checklist

- Set `NODE_ENV=production` and keep Supabase keys, bootstrap credentials and payment-provider secrets in the hosting platform's secret manager.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` to clients. Use HTTPS and secure cookies.
- Remove `BOOTSTRAP_ADMIN_PASSWORD` after first startup and disable public admin provisioning.
- Configure and test Supabase Auth email delivery, confirmation templates, token expiry and rate limits.
- Integrate a real payment provider and signed webhooks; keep demo deposits disabled.
- Implement official APIs/OAuth adapters for social platforms you intend to support.
- Configure database backups, migrations, monitoring, restore testing and audit logging.
- Review privacy, content rights, creator/clipper agreements, moderation, age and payout eligibility, tax and payout rules with qualified professionals for the operating markets.
- Add automated integration tests and security testing before handling real accounts or funds.
