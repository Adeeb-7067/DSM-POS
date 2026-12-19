# DSM-POS API

Base URL: `/api/v1`.

**Sign-in:**
- Send a bearer access token in the `Authorization` header.
- The refresh token is an httpOnly cookie, used only by `/auth/refresh`.

**Error format:** `{ code, message, details }`. Status codes:
- `400` validation, or bad JSON (since 19 Dec).
- `401` not signed in.
- `403` not allowed.
- `404` not found.
- `409` conflict, or a reused idempotency key.
- `413` request too large.
- `429` rate limit.

**Money** is integer paise everywhere.

**Idempotency:** `POST /pos/bills`, `/ops/exchanges`, `/ops/receipts`, `/ops/transfers`, `/ops/returns` and `/ops/invoices/:id/collect` need an `Idempotency-Key` header (8–128 characters). The same key with the same body replays the first answer. The same key with a different body gets `409 IDEMPOTENCY_KEY_REUSED`.
- Repeating the same key with the same body replays the saved result.
- Repeating it with a different body returns `409 IDEMPOTENCY_KEY_REUSED`.

The table below is a full route list and its permissions.

| Method and path | Permission | Notes |
|---|---|---|
| GET /health | none | Database up or down |
| GET /media/:id/file | **none** | Serves image bytes. See the security review |
| POST /auth/login, /auth/pin | none (rate-limited) | Body `{emailOrPhone, password}` / `{pin, deviceId}` |
| POST /auth/refresh, /auth/logout | refresh cookie | |
| GET /auth/me; POST /auth/change-password | signed in | |
| GET, POST /branches; GET, PATCH, DELETE /branches/:id; POST /branches/:id/close | branch view / manage | |
| GET, POST /locations; GET /locations/:id | location view / manage | |
| GET, POST /users; GET, PATCH /users/:id | user view / manage | PATCH needs `version` |
| GET /roles; PATCH /roles/:id | role view / manage | |
| /products (list, create, get, patch, variants, categories, brands); PATCH /products/stock-items/:id/price | product view / manage | |
| POST /identifiers/resolve | product view | SKU, `DSM1:` code or hyphen form |
| POST /identifiers/stock-items/:id/replace | identifier replace | |
| GET /inventory/balances, /inventory/movements | inventory view | |
| POST /pos/quote | pos bill | Price preview only. Does not check stock |
| POST /pos/bills | pos bill | Idempotent |
| GET /pos/invoices[/:id[/einvoice]] | pos bill | |
| GET /sales/invoices[/:id[/einvoice]] | invoice view | |
| GET, POST /customers | customer view / manage | |
| GET /reports/overview | report view | |
| GET, POST /ops/suppliers | purchase order view / create | |
| GET, POST /ops/receipts | purchase order view / GRN create | POST is idempotent |
| POST /ops/adjustments | adjustment create | Role value limit |
| GET, POST /ops/transfers; POST /ops/transfers/:id/receive | transfer view / create | POST /ops/transfers is idempotent. Receive is guarded by status |
| POST /ops/returns | return create | Idempotent. Role refund limit |
| POST /ops/exchanges | return create | Idempotent |
| POST /ops/invoices/:id/collect | pos bill | Idempotent. Guarded by the balance |
| GET, POST /ops/holds; POST /ops/holds/:id/recall | pos bill | |
| GET /ops/reports/sales, /ops/reports/stock | report view | `from`, `to`, `branchId` are validated |
| GET /ops/journals | journal view | |
| GET /ops/audit | audit view | |
| GET /ops/search | per section | Products, invoices, customers |
| GET /ops/customers/:id/history | customer view | |
| GET, POST /ops/warehouse-orders; POST /ops/warehouse-orders/:id/transition | transfer view / create | |
| POST /ops/stock-take | count manage | |
| PATCH /ops/stock-items/:id/kit | product manage | |
| GET, POST /desk/records; PATCH /desk/records/:id | per record kind | `data` is at most 64 KB |
| GET /desk/shifts/:id; POST /desk/shifts/:id/cash, /desk/shifts/:id/close | pos bill | |
| POST /desk/quotes/:id/convert | invoice create | |
| POST /desk/orders/:id/receive | GRN create | |
| POST /desk/supplier-returns | GRN create | |
| POST /desk/invoices/:id/cancel | invoice cancel | Reverses collections and writes an audit row |
| POST /desk/notices | customer view | Stored only. No provider is connected |
| POST /desk/import/products | product manage | CSV, at most 200 KB |
| GET /desk/export/:kind, /desk/reports, /desk/books, /desk/dues, /desk/categories, /desk/website | report, journal, customer or branch view | `/desk/website` writes a record on every GET |
| GET /desk/backup | report export | Not a real backup |
| GET, PATCH /desk/customers/:id | customer view / manage | |
| GET, PATCH, DELETE /media | product view / manage | |
| GET, PATCH /company | signed in / branch manage | |
