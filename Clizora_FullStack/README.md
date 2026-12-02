# Clizora — Supabase-backed marketplace

Clizora is a creator-to-clipper campaign marketplace. Creators publish campaigns, reserve budgets and set a rate per 1,000 eligible views. Clippers submit published clips for review. Approved clips can earn view-milestone payouts, limited by campaign escrow.

The Express API and existing web UI use Supabase Auth for accounts and Supabase Postgres for all application data. Financial updates that must be atomic run in database functions. The Supabase service-role key is used only by the server; it must never be exposed to the browser.

## Project structure

```text
Clizora_FullStack/
├── public/                 # Browser UI
├── src/
│   ├── data.js             # Supabase queries and response shaping
│   ├── supabase.js         # Server-only Supabase clients
│   ├── middleware/auth.js  # Supabase session cookies and role checks
│   ├── routes/             # Auth, dashboard, campaign, wallet and admin APIs
│   └── services/           # Payout engine and video analytics boundary
├── supabase/migrations/    # Postgres schema, RLS and atomic business functions
├── docs/
│   ├── API.md
│   └── DEVELOPMENT.md
├── .env.example
└── server.js
```

## Supabase setup

1. Create a Supabase project and copy its Project URL, anon/publishable key and service-role/secret key into a local `.env` copied from `.env.example`.
2. Keep `SUPABASE_SERVICE_ROLE_KEY` private. It bypasses row-level security and belongs only in the server environment.
3. Apply `supabase/migrations/20261119235503_create_clizora_schema.sql` to the project using the Supabase SQL Editor.
4. In Supabase Auth, enable email sign-ups and email confirmations. Configure the confirmation email template to include the one-time token (`{{ .Token }}`), because the app asks users to enter a code.
5. To provision an admin on first startup, set `BOOTSTRAP_ADMIN_EMAIL` and a private `BOOTSTRAP_ADMIN_PASSWORD` of at least 16 characters. The server creates/confirms the Auth user and promotes its profile to admin. Remove the password from the environment after startup; the admin role remains.

The migration creates profiles automatically when Supabase Auth users are created. Public sign-up can select only creator or clipper; admin accounts must be provisioned by the trusted server bootstrap process.

## Run locally

Requirements: Node.js 20+ and npm.

```powershell
Copy-Item .env.example .env
# Fill in the three Supabase values in .env
npm install
npm run dev
```

Open **http://localhost:3000** and create a creator or clipper account. Email verification is delivered by the Supabase Auth email provider. There are no seeded demo accounts.

## What works

- Supabase Auth registration, email-code verification, login and refreshable HTTP-only sessions.
- Profiles, campaigns, clip submissions, wallet balances and transaction ledger stored in Supabase Postgres.
- Creator campaign creation, escrow reservation, pause/resume and end/refund.
- Clipper campaign discovery and clip submission; creator approval/rejection and feedback.
- Admin user suspension, payout review and development-only test view updates.
- Per-1,000-eligible-view earnings, capped by remaining campaign escrow.

## Important limitations

- **Payments:** Deposits are simulated in development only. Payout requests are recorded for admin review; no real money is transferred.
- **Social views:** Real counts require approved official platform APIs, OAuth consent, token storage/refresh and platform-specific adapters. Development admins can adjust test view counts; these are disabled in production.
- **Email:** Account verification is handled by Supabase Auth. Configure its email provider and templates in the Supabase dashboard.
- **Currency:** The UI currently displays `$`. Change formatting and business rules together before using a different currency.

Read [docs/DEVELOPMENT.md](./docs/DEVELOPMENT.md) before deploying.
