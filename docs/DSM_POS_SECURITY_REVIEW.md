# DSM-POS security review

## In place (verified)

- **Passwords and PINs:** passwords are hashed. PINs are looked up through an HMAC with a pepper. Login is locked for 15 minutes after 5 failures. Login and PIN attempts are rate-limited, and so are manager-PIN approvals (5 per 15 minutes).
- **Sessions:** short-lived access tokens, rotating refresh sessions stored as hashes, and a refresh cookie that JavaScript cannot read.
- **Access:** role permissions and branch scope are enforced on the server for every route checked. Deep links are blocked in the UI too.
- **Web protections:** `helmet` security headers and CORS limited to `CLIENT_ORIGIN`.
- **Input validation:** Zod checks every write route. Mongo operator injection in login and search was rejected (tested live). Script and `onerror` payloads render as text in every screen tried.
- **Logs:** secret keys are redacted. Errors are serialised without credentials.
- **Integrity:** the stock ledger, journals, price history and audit log are insert-only.

## Open findings

| # | Severity | Finding | Fix |
|---|---|---|---|
| S1 | High | `GET /api/v1/media/:id/file` needs no sign-in and does not check the company | Short-lived signed URLs, or a cookie-authenticated media route |
| S2 | High | `/desk/backup` returns payroll, salary and bank records to anyone with `report.export`, with no branch scope. It is also not a real backup | Replace it with a database dump job (see the roadmap) and remove or limit the endpoint |
| S3 | Medium | PIN login failures do not count toward account lockout, and rate limits are kept in memory only | Count PIN failures per user and move limits to Mongo before running more than one server |
| S4 | Medium | The demo accounts and passwords are always shown on the login page | Show them only when `NODE_ENV !== 'production'` |
| S5 | Medium | `express.json` allows 6 MB, and held-bill payloads are `z.unknown()` | Lower the limit outside media upload and give holds a schema |
| S6 | Medium | Desk edits (`updateRecord`), shift cash moves, collections, returns, transfers and supplier returns write no audit row | Add `writeAudit` in the same transaction |
| S7 | Low | Unique indexes on phone, email and SKU are global | Fine for a single company. Scope them per company before any multi-company use |
| S8 | Low | `GET /desk/website` writes a record on every read | Make it read-only |
| S9 | Info | The production JWT secrets and PIN pepper were pasted into chat on 18 Dec | **Rotate them before go-live.** Changing the pepper resets every PIN |

## Fixed 19 Dec

- **Malformed JSON** no longer returns a 500 with a generic message.
- **A reused idempotency key with a different cart** is refused.
- **Desk record details** are limited to 64 KB.
- **The staff invite** can limit a user to one branch. Before, it always granted all branches.
