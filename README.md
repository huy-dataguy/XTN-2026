<div align="center">

# XTN-2026

### Fundraising, Order & Inventory Management Platform

A production full-stack platform powering a 34-member, 7-team volunteer fundraising campaign — from member order requests and multi-batch warehouse receipts to live KPI tracking, public leaderboards and cash reconciliation.

[![Status](https://img.shields.io/badge/status-live%20in%20production-brightgreen)](https://volunteer-vovinam-hcmute.vercel.app/live)
[![Web](https://img.shields.io/badge/web-Vercel-black?logo=vercel)](https://volunteer-vovinam-hcmute.vercel.app)
[![API](https://img.shields.io/badge/API-Vercel-black?logo=vercel)](https://xtn-api.vercel.app/health/ready)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-336791?logo=postgresql&logoColor=white)](https://neon.tech)
[![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)

[Live public leaderboard](https://volunteer-vovinam-hcmute.vercel.app/live) ·
[Member portal](https://volunteer-vovinam-hcmute.vercel.app) ·
[API health](https://xtn-api.vercel.app/health/ready) ·
[Source code](https://github.com/huy-dataguy/XTN-2026)

</div>

![XTN-2026 public leaderboard](docs/screenshots/live-leaderboard.png)

> Public read-only leaderboard (`/live`) running in production. The public view exposes campaign totals, weekly results, team standings and individual rankings — never orders, inventory, costs, cash records or customer data.

---

## At a Glance

| Production snapshot (Dec 2026) | Verified capacity & engineering |
| --- | --- |
| **34** campaign members · **7** teams | **1,000** members × **26** weeks load-tested locally |
| **23** PostgreSQL tables · **46** indexes | **26,000** receipt lots · **104,400** stock movements in benchmark |
| **72** versioned REST routes under `/api/v1` | **p95 ≤ 5.9 s** for full-organization analytics at concurrency 5 |
| **113** orders · **425** receipt lots · **967** stock movements | **p95 72–955 ms** across transactional write flows |
| **569** immutable audit events · **600** idempotent commands | **8** unit tests + **39** PostgreSQL integration scenarios |

<sub>Production figures are from the 2026-12-20 deployment verification. Load-test figures are from a local synthetic benchmark on the earlier data layer — see [Scale verification](docs/redesign/scale-verification.md); they are not a Neon production SLA.</sub>

---

## What It Solves

XTN-2026 replaces spreadsheets and manual handoffs for a volunteer fundraising campaign that buys inventory centrally, distributes it to members, collects sales, tracks weekly KPIs and publishes a live competition leaderboard.

The platform handles the full operating loop:

- **Ordering & fulfillment** — members submit order requests against an open campaign week; admins approve, reject, pack and track deliveries, record partial or full receipts, adjust confirmations and close short deliveries with a reason.
- **Inventory & lot tracking** — central warehouse stock with reserved/available quantities, immutable receipt lots carrying price and cost snapshots, and a movement ledger for sales, damage, gifts and write-offs.
- **Weekly KPI & campaigns** — configurable Monday–Sunday order weeks, automatic locking of ended weeks, KPI phases and frozen snapshots, team and individual rankings.
- **Finance & operations** — cash-in/cash-out statements with generated references, tags, voiding, internal tasks with multiple assignees, and audit history.
- **Public transparency** — a read-only `/live` leaderboard for stakeholders with no access to orders, inventory balances, costs, cash records or customer data.

---

## Screenshots

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/member-leaderboard.png" alt="Member leaderboard" />
      <br /><sub><b>Competition dashboard</b> — weekly results, team standing and KPI progress.</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/admin-orders.png" alt="Order management" />
      <br /><sub><b>Order operations</b> — 7 workflow tabs, week filter, search and approve/reject actions.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/admin-inventory.png" alt="Inventory management" />
      <br /><sub><b>Warehouse & products</b> — sellable, damaged, reserved and available stock per product.</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/live-mobile.png" alt="Mobile public leaderboard" width="390" />
      <br /><sub><b>Mobile public leaderboard</b> — responsive from 320 px to 1920 px.</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>See the full-page competition dashboard and login screen</b></summary>
<br />
<img src="docs/screenshots/member-leaderboard-full.png" alt="Full competition dashboard" />
<br /><br />
<img src="docs/screenshots/login.png" alt="Member portal login" />
</details>

<sub>Screenshots of the public leaderboard are from production. Signed-in workspace screenshots use a seeded local dataset to avoid exposing real member data. The UI is Vietnamese, matching the campaign's operating team.</sub>

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Client"]
    W["React 19 + TypeScript<br/>Vite SPA"]
    L["Public /live page<br/>read-only"]
  end

  subgraph API["Vercel Serverless API"]
    E["Express 5 · /api/v1"]
    H["HTTP layer<br/>Zod validation · JWT auth · rate limits"]
    APP["Domain & application layer<br/>orders · inventory · KPI · finance · analytics"]
    INF["Infrastructure layer<br/>pg pool · transactions · repository"]
  end

  subgraph Data["Data"]
    PG[("Neon PostgreSQL 18<br/>23 tables · 46 indexes")]
  end

  W -->|"HTTPS · JWT"| E
  L -->|"Rate-limited public API"| E
  E --> H --> APP --> INF --> PG
  W -.->|"GET /api/v1/public/*"| E
```

### Architecture principles

- **Layered backend** — business rules live in `backend/src/domain` and `backend/src/application`; Express routes, Zod request schemas and auth live in `backend/src/http`; PostgreSQL access and transactions live in `backend/src/infrastructure`.
- **Server-side financial truth** — the frontend renders API projections for money, stock, KPI and rankings; it never recalculates accounting values.
- **Transactional integrity** — every write runs in a PostgreSQL transaction guarded by a shared `pg_advisory_xact_lock` to serialize conflicting writes against period closure and stock corrections.
- **Versioned API** — all business routes live under `/api/v1`; legacy `/api` write paths return `410 Gone`.
- **Additive migrations** — `backend/src/infrastructure/schema.sql` is idempotent and runs during the Vercel build before new functions receive traffic.

---

## Engineering Highlights

### Correctness under concurrency

- PostgreSQL advisory write lock + `REPEATABLE READ READ ONLY` analytics snapshots.
- Optimistic versioning on mutable entities and idempotency keys on every write command.
- Stable `actor + operation + idempotency key` deduplication with canonical payload hashes stored in `commands`.
- Immutable receipt lots and movement ledger; corrections and adjustments post reversing entries instead of mutating history.
- Guardrails against negative historical balances, late/backdated receipts and writes into closed periods.

### Auditability & data integrity

- Append-only audit trail (`audit_events`, `product_revisions`, `order_receipt_logs`).
- Price and unit-cost snapshots captured at receipt time; missing costs stay explicitly unknown rather than being invented.
- Soft-delete tombstones with restore for products, orders, tags, gift items and accounts that are referenced by history.
- Weekly KPI snapshots frozen at period close; revenue remains a live projection over finalized orders.
- Pre-deploy verification compared all 22 existing Neon tables by row count and row-level MD5 hash: **22/22 matched, 0 row differences**.

### Security

- Short-lived HS256 JWT sessions tied to a per-user `tokenVersion` in PostgreSQL; password reset, disable, delete and logout revoke active sessions.
- Bcrypt password hashing (cost 12), invite-only distributor registration, and explicit admin bootstrap.
- Strict Zod validation on request payloads and query parameters; structured error responses with request IDs.
- Helmet, explicit CORS allowlist, 100 KB JSON body limit and layered per-IP/per-actor rate limits.
- No credentials, secrets or connection strings committed to the repository.

### Performance & verification

- Load-tested with real HTTP traffic and Chromium on a synthetic dataset of **1,000 members / 200 products / 26 weeks / 26,000 receipt lots / 104,400 movements**.
- Full-organization 26-week analytics: **p95 5.8 s** across 10 requests at concurrency 5 after query and index optimization.
- Write flows: create order **p95 660 ms**, approve order **72 ms**, receive goods **798 ms**, close period **44 ms**.
- Query plans were measured before/after indexing; the benchmark also uncovered and fixed a repeated full-history scan pattern.
- Verification covers backend unit tests, 39 PostgreSQL integration scenarios, frontend strict typecheck/lint/build, and Playwright browser/responsive checks across Chromium, Firefox and WebKit from 320 px to 1920 px.

> The 1,000-member benchmark ran on a local synthetic dataset and an earlier local data layer. It demonstrates code-path capacity and query behaviour, not a guaranteed cloud SLO.

---

## Tech Stack

| Area | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 8, TanStack Query, React Router, Zod |
| Backend | Node.js 24, Express 5, `pg`, Zod, `jsonwebtoken`, `bcryptjs`, Helmet, `express-rate-limit` |
| Database | PostgreSQL 18 on Neon (pooled connection, SSL) |
| Deployment | Vercel serverless API + Vercel static SPA; build-time schema migration |
| Testing & verification | Node test runner, Playwright (Chromium/Firefox/WebKit), evidence JSON in `docs/` |

---

## API Overview

All business endpoints are versioned under `/api/v1`. Request contracts are maintained in [`contracts/requests.v1.json`](contracts/requests.v1.json).

| Area | Representative endpoints |
| --- | --- |
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| Orders | `GET/POST /orders`, `PUT /orders/:id/status`, `POST /orders/:id/receipts`, `POST /orders/:id/receipts/adjustments`, `POST /orders/:id/short-close` |
| Order analytics | `GET /orders/statistics`, `GET /orders/receipt-logs`, `GET /analytics/weekly`, `GET /analytics/fundraising` |
| Inventory | `GET/POST /products`, `POST /products/:id/adjust`, `POST /products/:id/activity`, `GET /products/:id/history`, `GET /inventory` |
| Weeks & KPI | `GET/POST /order-weeks`, `POST /order-weeks/:id/lock`, `GET /kpi`, `POST /kpi/phases` |
| Finance & tasks | `GET/POST /statements`, `POST /statements/:id/void`, `GET /cash/summary`, `GET/POST /tasks` |
| Public read-only | `GET /public/config`, `GET /public/order-weeks`, `GET /public/fundraising` |
| Operations | `GET /health/live`, `GET /health/ready` |

Error responses are structured as `{ code, message, requestId }`, with domain-specific codes such as `ORDER_WEEK_LOCKED`, `PERIOD_CLOSED`, `VERSION_CONFLICT`, `FEATURE_DISABLED` and `RATE_LIMITED`.

---

## Project Structure

```text
XTN-2026/
├── backend/
│   ├── src/
│   │   ├── domain/           # Policies, money/time rules, validation primitives
│   │   ├── application/      # Orders, receipts, inventory, analytics, KPI, fundraising
│   │   ├── http/             # Express routes, auth, schemas, public endpoints
│   │   └── infrastructure/   # pg pool, transactions, repository, schema.sql
│   ├── scripts/              # Migration, admin bootstrap, cleanup utilities
│   └── test/                 # Unit tests and PostgreSQL integration scenarios
├── frontend/
│   ├── src/
│   │   ├── features/         # Orders, inventory, leaderboard, finance, members, settings
│   │   └── shared/           # API client, UI primitives, shared types
│   └── e2e/                  # Playwright specs
├── contracts/requests.v1.json
├── docs/
│   ├── screenshots/          # README screenshots
│   ├── production/           # Deployment, health and responsive verification
│   └── redesign/             # Architecture, contracts, runbook and evidence
└── scripts/                  # Verification and operational utilities
```

---

## Run Locally

**Requirements:** Node.js 24, npm, PostgreSQL 17+ (Neon or local), and a database reachable through `DATABASE_URL`.

```bash
git clone https://github.com/huy-dataguy/XTN-2026.git
cd XTN-2026
npm ci --prefix backend
npm ci --prefix frontend
```

### 1. Configure the backend

```bash
cd backend
cp .env.example .env
```

Set at least:

```env
DATABASE_URL=postgresql://user:password@host/database?sslmode=require
JWT_SECRET=replace-with-a-random-secret-of-at-least-32-characters
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
PORT=5000
```

Apply the schema and create the first administrator:

```bash
npm run migrate

BOOTSTRAP_ADMIN=true \
ADMIN_USERNAME=admin \
ADMIN_NAME="Store Owner" \
ADMIN_PASSWORD="choose-a-password-at-least-12-chars" \
npm run bootstrap:admin
```

Start the API (default `http://127.0.0.1:5000`, health check at `/health/ready`):

```bash
npm start
```

### 2. Start the frontend

```bash
cd frontend
VITE_API_BASE_URL=http://127.0.0.1:5000/api/v1 npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:5173`, sign in with the bootstrap admin, then create team groups, products and member accounts from the UI.

---

## Testing

```bash
# Backend unit tests
cd backend
npm test

# PostgreSQL integration scenarios (database name must start with xtn_test)
TEST_DATABASE_URL="postgresql://user:password@host/xtn_test?sslmode=require" \
npm run test:integration

# Frontend quality gates
cd ../frontend
npm run typecheck
npm run lint
npm run build
```

Integration tests use an isolated `xtn_test*` database and never touch production data. Production migration and deployment evidence lives in [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) and [`docs/production/`](docs/production/).

---

## Documentation

- [Project status & handover](docs/PROJECT_STATUS.md) — current production state, verified features and limitations.
- [PostgreSQL (Neon) + Vercel](docs/production/postgres-neon.md) — cloud architecture, deployment and operations.
- [Implementation contract](docs/redesign/implementation-contract.md) — business rules and workflow invariants.
- [Data contract](docs/redesign/data-contract.md) — entities, accounting definitions and API semantics.
- [Scale verification](docs/redesign/scale-verification.md) — benchmark methodology, results and limitations.
- [Request contracts](contracts/requests.v1.json) — JSON schemas for API request bodies.

---

<div align="center">
<sub>Built with Node.js, PostgreSQL, React and TypeScript · Live on Vercel + Neon</sub>
</div>
