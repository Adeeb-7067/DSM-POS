# DSM-POS automation matrix

**Engine status:**
- `core/outbox.ts` has retries, backoff and a 10-attempt cap, and `jobs/outboxWorker.ts` runs with the API.
- **Nothing calls `enqueue()` and no handler is registered**, so no event-driven automation exists yet.
- The automations that *do* exist run synchronously inside the transaction that caused them, which is the right place for money and stock.

| Business event | Required action | Status | Where / gap |
|---|---|---|---|
| Sale finalised | Invoice, stock deduction, journal, audit row | **Working** (one transaction) | `pos/billing.ts` |
| Sale finalised | Customer created or found by phone | Working | Name and GSTIN are not updated for an existing customer |
| Sale finalised | Register expected cash | Partial | Computed later from invoices. Invoices have no shift id (N3) |
| Payment collected | Invoice balance, journal | Working | No audit row or receipt number (N4) |
| Payment collected | Wallet decremented | Working | No wallet ledger (N5) |
| Product returned | Stock back, credit note, journal, refund | Working | No audit row |
| Invoice cancelled | Stock back, journal reversal, collections refunded, audit row | **Working since 19 Dec** | |
| Goods received | Stock, weighted average cost, GRN journal, audit row | Working | No partial receipt |
| Transfer dispatched / received | In-transit, then on-hand | Working | No audit row, no overdue escalation |
| Low stock detected | Replenishment suggestion | Partial | Reorder list in Reports, prefills a purchase order. No task or notification |
| Nightly | Stock balances versus ledger | Working | Audit row only. No alert (N21) |
| Register closed | Closing report, manager review if the difference is over ₹500 | Partial | No over/short journal, no printed Z report |
| Cash difference | Manager review task | Partial | The PIN is required at close. No task is created |
| Invoice overdue | Collection task or reminder | Missing | N20, N21 |
| Quotation near expiry | Follow-up task | Missing | Quotes have no validity date |
| Purchase request approved | Prepare purchase order | Missing | No approval workflow (N16) |
| Supplier payment | Supplier ledger | Missing | No supplier payments (Task 18) |
| Repair overdue / warranty expiry | Escalation or reminder | Missing | No repairs or warranty (N18) |
| Attendance approved / payroll approved | Payroll input, salary journal | Missing | N17 |
| Day closed / month closed | Management summary, closing reports | Missing | N23, period lock N14 |

## Rules the engine must follow (for N20)

- Emit the event inside the same transaction as the business write (outbox pattern). Deliver it after commit.
- Key each handler by (event id, handler) so retries never double-act.
- Messaging stays disabled in local and test environments unless a sandbox is configured.
- Money and stock actions are never triggered automatically from an event without the approval rules in N16.
