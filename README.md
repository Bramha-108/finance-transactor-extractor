# Vessify Finance — Transaction Extractor

A tiny, production-shaped personal finance transaction extractor with real
authentication, multi-tenant data isolation, and cursor-paginated APIs.

```
vessify-finance/
├── backend/   Hono + Prisma + Postgres + Better Auth (API)
├── frontend/  Next.js 15 App Router + Auth.js + shadcn/ui (UI)
└── docker-compose.yml   local Postgres for development
```

## Architecture & how the pieces fit together

**Auth is split into two cooperating layers, on purpose:**

- **Better Auth (backend)** is the source of truth for identity. It hashes
  passwords, issues sessions (7-day expiry) and short-lived JWTs, and owns
  the `organization` plugin that gives us multi-tenancy: every user gets a
  personal `Organization` on sign-up (via a `databaseHooks.user.create.after`
  hook), and every protected route resolves `organizationId` **only** from
  that trusted server-side session — never from the request body or query
  string. This is what makes cross-tenant access impossible even if a client
  tampers with a request payload (see `backend/tests/isolation.test.ts`).
- **Auth.js (frontend)** is the session layer for Next.js: it owns the
  browser cookie, middleware-based route protection, and React Server
  Component access to `auth()`. Its `Credentials` provider does **not**
  reimplement auth — it forwards email/password to Better Auth's
  `/api/auth/sign-in/email` endpoint and stores the returned Better Auth
  token inside the Auth.js JWT. Every API call from the frontend is proxied
  through a Next.js Route Handler (`app/api/transactions/**`) that reads the
  Auth.js session server-side and attaches that token as `Authorization:
Bearer <token>` — so the token never reaches client-side JavaScript.

**Data isolation, two layers deep:**

1. **Application-level (primary):** `backend/src/middleware/auth.ts` resolves
   `organizationId` from the verified session + a `Member` table lookup, and
   every Prisma query in `backend/src/routes/transactions.ts` filters by it.
2. **Database-level (bonus):** `backend/prisma/rls/enable_rls.sql` enables
   Postgres Row-Level Security on `transaction`/`member`, scoped to a
   `app.current_org_id` session variable set via `withTenantContext()` in
   `backend/src/db.ts`. Even a raw SQL bug or missing `where` clause can't
   leak cross-tenant rows once this is applied.

**Scalability patterns:**

- Cursor pagination (`GET /api/transactions?cursor=&limit=`) ordered by
  `(createdAt desc, id desc)`, backed by a composite index
  `Transaction(organizationId, createdAt)` — single query, no N+1, stays fast
  as the table grows (unlike offset pagination).
- Per-user rate limiting on the extraction endpoint
  (`backend/src/lib/rateLimit.ts`), 30 requests/minute.

## The extraction engine

`backend/src/lib/extractor.ts` is a small, deliberately rule-based parser (no
LLM call, no external API) that handles three different real-world formats
without a single shared structure:

| Sample | Format |
|---|---|
| 1 | Labeled fields (`Date:`, `Description:`, `Amount:`, `Balance after transaction:`) |
| 2 | Narrative SMS-style (`Uber Ride * Airport Drop\n12/11/2025 → ₹1,250.00 debited`) |
| 3 | Messy single-line dump (`txn123 2025-12-10 Amazon.in Order #403-... ₹2,999.00 Dr Bal 14171.50 Shopping`) |

It extracts merchant, ISO date, signed amount + direction, post-transaction
balance, a heuristic category, and a **confidence score** (0–1) that's the
sum of how many of those signals it found and how reliable each signal type
is — e.g. an explicit `Amount:` label scores higher than guessing direction
from a bare "Dr"/"Cr" suffix. All three samples score above 0.4 confidence;
clearly-bad input scores below 0.2. See `backend/tests/extractor.test.ts`.

## Setup

### 1. Database

```bash
docker compose up -d           # starts Postgres on :5432
cd backend
cp .env.example .env           # edit DATABASE_URL/BETTER_AUTH_SECRET if needed
npm install
npx prisma migrate dev --name init
# Bonus: enable Postgres Row-Level Security
psql "$DATABASE_URL" -f prisma/rls/enable_rls.sql
```

### 2. Backend

```bash
cd backend
npm run dev        # http://localhost:4000
```

### 3. Frontend

```bash
cd frontend
cp .env.local.example .env.local
npm install
npm run dev         # http://localhost:3000
```

Open `http://localhost:3000/register`, create an account, and you're in.

## API reference

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/api/auth/sign-up/email` | — | register (Better Auth) |
| POST | `/api/auth/sign-in/email` | — | login, returns `{ token, user }` |
| POST | `/api/auth/sign-out` | session | |
| POST | `/api/transactions/extract` | bearer/session | `{ text }` → saved transaction + extracted fields |
| GET | `/api/transactions?cursor=&limit=` | bearer/session | cursor-paginated, tenant-scoped |

> The spec's literal `POST /api/auth/register` / `POST /api/auth/login` paths
> are Better Auth's `sign-up/email` / `sign-in/email` routes under the hood —
> Better Auth owns and auto-generates the `/api/auth/*` surface; we mount it
> as-is rather than hand-rolling duplicate routes.

## Tests

```bash
cd backend
npm test
```

13 Jest tests, all passing locally:

- **Extraction (6):** all three sample formats parse correctly end-to-end,
  plus garbage input, credit-direction inference, and confidence bounds.
- **Auth middleware (4):** rejects no-session, rejects no-org-membership,
  rejects a resolved-but-nonexistent membership (defense in depth), and
  correctly attaches `{ userId, organizationId }` on success.
- **Isolation (3):** list queries are scoped to the caller's
  `organizationId` only, two different tenants never share a `where`
  clause, and a spoofed `organizationId`/`userId` in a POST body is silently
  ignored in favor of the server-derived auth context.

### E2E (bonus)

```bash
cd frontend
npm run test:e2e   # requires both backend + frontend running against a test DB
```

Covers the full register → login → parse → see-it-in-the-table flow, plus a
two-user isolation check (User B never sees User A's transaction).

## Live Production Deployments

Both the frontend and backend have been successfully deployed to production on Vercel and are fully integrated.

* **Frontend Website**: [https://frontend-two-sigma-73.vercel.app](https://frontend-two-sigma-73.vercel.app)
* **Backend API**: [https://backend-phi-two-27.vercel.app](https://backend-phi-two-27.vercel.app)
* **Database**: Managed PostgreSQL on Supabase with Row-Level Security (RLS) policies applied.

### Production E2E Verification
You can execute the Playwright E2E test suite directly against the live production deployment:
```bash
cd frontend
npx cross-env E2E_BASE_URL="https://frontend-two-sigma-73.vercel.app" npm run test:e2e
```
Both user authentication flow and multi-tenant transaction isolation tests pass successfully against the production deployment.

## Known scope limits / what to do next

- The Auth.js↔Better Auth bridge re-implements a thin `Credentials` provider rather than using a maintained Better Auth↔NextAuth adapter package, since none is officially published as of writing — it's a deliberate, documented seam (see `frontend/lib/auth.ts`), not an oversight.
- To run or develop locally, ensure you set up the environment variables in `.env` (backend) and `.env.local` (frontend) pointing to local or test database instances.
