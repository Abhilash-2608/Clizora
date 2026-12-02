# Clizora API reference

All routes are served from the same origin under `/api`. Requests and responses use JSON. Authenticated routes use HTTP-only access and refresh cookies issued from Supabase Auth sessions. The browser does not call Supabase directly.

## Authentication

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Register through Supabase Auth and send a verification code |
| POST | `/api/auth/verify-otp` | Verify the Supabase email code, create a session and sign in |
| POST | `/api/auth/resend-verification` | Resend a signup verification code |
| POST | `/api/auth/login` | Sign in with email and password |
| POST | `/api/auth/logout` | Clear the session cookies |
| GET | `/api/auth/me` | Return the current authenticated user |
| GET | `/api/dashboard` | Return role-specific dashboard data |

Example registration body:

```json
{
  "role": "creator",
  "name": "Sample Creator",
  "email": "creator@example.com",
  "age": 21,
  "handle": "https://youtube.com/@samplecreator",
  "password": "a-long-password"
}
```

Verification body: `{ "email": "creator@example.com", "code": "123456" }`.

## Campaigns

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| GET | `/api/campaigns` | All | List campaigns visible to the current role |
| POST | `/api/campaigns` | Creator | Create a campaign and reserve wallet budget |
| PATCH | `/api/campaigns/:id/status` | Owner / admin | Pause, resume or end a campaign |

Campaign create body: `title`, `sourceUrl`, `brief`, `rate`, `budget`.

Status body: `{ "status": "paused" }`, `{ "status": "active" }` or `{ "status": "ended" }`. Ending refunds unused budget to the creator.

## Submissions

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| GET | `/api/submissions` | All | List role-visible submissions |
| POST | `/api/submissions` | Clipper | Submit a published clip URL |
| PATCH | `/api/submissions/:id/review` | Campaign creator | Approve or reject a pending clip |

Clip submission body: `{ "campaignId": "...", "clipUrl": "https://..." }`.

Review body: `{ "status": "approved", "feedback": "Optional note" }`.

## Wallet

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| GET | `/api/wallet` | Creator / clipper | Current balance and transaction list |
| POST | `/api/wallet/demo-deposit` | Creator, development only | Add simulated funds |
| POST | `/api/wallet/payout-request` | Clipper | Request manual payout review |

Demo deposit body: `{ "amount": 100, "method": "UPI demo" }`.

Payout body: `{ "amount": 10, "method": "UPI", "destination": "example@upi" }`.

## Admin

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/admin/overview` | Admin metrics, users, campaigns, submissions and payouts |
| PATCH | `/api/admin/users/:id/ban` | Toggle user suspension |
| PATCH | `/api/admin/payouts/:id` | Mark payout as paid or reject/refund it |
| POST | `/api/admin/submissions/:id/test-views` | Set a test view count; disabled in production |

Admin payout body: `{ "action": "paid" }` or `{ "action": "reject" }`.

Test view body: `{ "views": 6000 }`.

## Health check

`GET /api/health` returns a small API process status response. It does not guarantee that Supabase Auth, payment, email or social-platform integrations are available.
