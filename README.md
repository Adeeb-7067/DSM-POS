# DSM Enterprise

Shop software for DSM: branches, stock, POS and GST. This repository is the foundation — sign-in, roles, branch scope, and the platform pieces later modules will share (transactions, document numbers, idempotency, audit, outbox).

## Run it

Node.js 20 or newer.

```bash
copy .env.example .env
```

On macOS or Linux, use `cp .env.example .env`. Edit the three secrets. Each must be at least 16 characters.

```bash
docker compose up -d
npm install
npm run seed
npm run dev
```

If Docker is not installed, `npm run dev:memory` starts a temporary database, loads the seed, and runs the API. Open a second terminal and run `npm run dev -w client`. That database is empty again when you stop the process.

- API: http://localhost:3848
- App: http://localhost:3847

`MONGODB_URI` must be a **replica set**. Bills are saved in multi-document transactions, which a standalone MongoDB cannot do. `docker compose up -d` starts a single-node replica set and advertises it as `localhost:27017`. An Atlas replica-set URI works too.

Copy `.env.example` to `.env` in the repo root. `npm run dev` from a workspace still finds that file.

## Seed logins

| Person | Email | Password | Scope |
|---|---|---|---|
| Owner | owner@dsm.test | Owner@123 | All branches |
| Bhopal manager | bpl.manager@dsm.test | Manager@123 | Bhopal |
| Bhopal cashier | bpl.cashier@dsm.test | Cashier@123 | Bhopal. PIN `1234` on device `bpl-counter-1` |
| Warehouse | store@dsm.test | Store@123 | Bhopal |
| Accountant | accounts@dsm.test | Accounts@123 | All branches |

Bhopal and Indore share one Madhya Pradesh GSTIN. Nagpur has a Maharashtra GSTIN, so inter-state GST can be tested later. Each branch has Store Floor, Warehouse and Damaged, and one register (`bpl-counter-1`, `ind-counter-1`, `ngp-counter-1`).

Running `npm run seed` again does nothing if DSM already exists. Drop the database to seed from scratch.

## Tests

```bash
npm test
npm run typecheck
```

Tests start their own replica set (`mongodb-memory-server`). The first run downloads a MongoDB binary.

## Layout

```
shared/src     money formatting and the login schema, used by the API and the app
server/src/core        transactions, auth tokens, scope, audit, counters, idempotency, outbox
server/src/modules     organization, users, registers
server/src/jobs        outbox worker
server/src/seed
client/src             sign-in and the branch home
```

A module’s models are only used by that module’s service. Money is integer paise. Audit logs are insert-only.

## Status

See [PROJECT_STATUS.md](PROJECT_STATUS.md) for what is done and what is still missing.

## What is built

Sign-in, roles, branch scope, the product catalog with QR codes, GST calculation, stock, price lists and POS billing are in place. A completed bill saves an invoice number, the GST split, the stock movement and a balanced journal.

Still to build: purchasing, transfers, the rest of the sales documents, reports, the website API and HR.
