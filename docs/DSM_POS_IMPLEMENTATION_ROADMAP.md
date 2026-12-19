# DSM-POS implementation roadmap

The detailed, testable task list stays in [`tasks/plan.md`](../tasks/plan.md) and [`tasks/todo.md`](../tasks/todo.md) (Releases 0–3, Tasks 1–27). This page maps the brief's phases onto those releases and adds the items the 19 Dec audit found that the plan did not have yet. Items marked **new** should be copied into `tasks/todo.md` when they are scheduled.

## Phase 0: audit (done 19 Dec)

The audit documents are in this folder. The baseline test results are in the [test report](DSM_POS_TEST_REPORT.md).

## Phase 1: core transaction reliability = Release 0 and Release 1

**Already in the plan:**
- Tasks 1–6 (Release 0, done).
- Task 7 (decisions and status docs).
- Tasks 8–15 (shift, PIN login, manager approval, counter safety, exchange, printing, scanner test, counter checks T01–T06).

**Done during the audit:**
- Idempotency body check, bad-JSON 400, desk-record size cap.
- Cancel refunds later collections and wallet money, with an audit row.
- Shift summary excludes cancelled bills.
- Exchange on a part-paid bill.
- Return status set to paid when the due is cleared.
- Label print fix.
- Staff branch scope on invite.

**New items to add:**

| # | Item | Why |
|---|---|---|
| N1 | ~~Idempotency keys on goods receipt, due collection, return and transfer~~ **Done 19 Dec** (`useSubmitKey` in the frontend, replay tests) | A double-click receives stock or collects money twice |
| N2 | Credit limit and payment terms on the customer (set in Customers and the Customer desk), enforced for pay-later. **Needs decision D1** | Today pay-later is unlimited |
| N3 | Link invoices to the open shift and register. Post pay-in/out and over/short to the books. Subtract cash expenses from expected cash | The register and the books disagree |
| N4 | Audit rows for collect, return, transfer, supplier return, shift cash and close, and desk record edits | Traceability |
| N5 | Wallet movement ledger, insert-only, reconciled against the WALLET account | Wallet balance has no history |
| N6 | Paging or server search for product pickers (POS tiles, Purchases, Transfers, Labels, Quotes, purchase orders) | Only the first 100 products load |
| N7 | ~~Hide demo logins in production~~ **Done 19 Dec** (development builds only; checked the production bundle). Still open: rotate the JWT secrets and PIN pepper before go-live | Security S4, S9 |

## Phase 2: inventory, procurement and fulfilment = Release 3, plus Release 2 Task 18

**Already in the plan:**
- Supplier bills and payments (Task 18).
- Partial receiving with damaged and missing counts (Task 22).
- Transfer discrepancies (Task 23).
- Approved stock counts (Task 24).
- Reorder suggestions (Task 25).
- Damage write-off (Task 26).
- Transfer requests (Task 27).

**New items to add:**
- **N8:** multi-line goods receipt, transfer and supplier return screens.
- **N9:** per-kind schemas for purchase orders, quotes, promos and shifts. Move purchase orders to a real model with approval.
- **N10:** warehouse orders create an invoice or delivery challan and post COGS, with their own number series.
- **N11:** stock location (bin and rack) management UI.
- **N12:** device registry, a scanner test page (Task 14), and printer binding to the counter.
- **N13:** authenticated media links, and image storage moved out of Mongo documents.

## Phase 3: business operations and finance = Release 2, plus new

**Already in the plan:** GSTR-1 and GSTR-3B (Tasks 16–17), multi-invoice payments (Task 19), cash, bank and day books (Task 20), inter-GSTIN transfer invoices (Task 21).

**New items to add:**
- **N14:** equity and opening balances, a real balance sheet and profit and loss, manual journals, and period locking (enforce `accounting.period.manage`).
- **N15:** customer and supplier statements from the journal, so there is one source of truth.
- **N16:** an approval queue wired to real actions: discount, refund over limit, stock adjustment, purchase order, cash difference. Enforce the approve permissions that already exist.
- **N17:** HR. Attendance linked to user accounts with times, leave, a payroll calculation that posts a journal, and payslips. **Needs decision D5** (payroll policy).
- **N18:** customer desk. Repair job cards, warranty by serial, ticket assignment and SLA.
- **N19:** a real backup (scheduled `mongodump` or Atlas backup) plus a tested restore. Remove the `/desk/backup` data dump.

## Phase 4: automation and productivity

- **N20:** wire the outbox. Emit events on bill, collection, return, transfer, low stock and shift close. Add handlers for in-app notifications first, then WhatsApp, SMS and email. **Needs provider accounts (D6).**
- **N21:** a task and notification centre: overdue dues become a task, and so do stock check mismatches, cash differences and overdue transfers.
- **N22:** a Ctrl+K command palette and global search across suppliers, quotes, purchase orders and transfers.
- **N23:** a daily owner summary generated at day close.

## Phase 5: intelligence (only after Phases 1–3 are stable)

Demand forecasting, a read-only AI assistant over permitted data, an owner mobile view, a UPI QR or payment gateway with server-side confirmation, and offline billing beyond the current safe subset.

## Decisions needed (in addition to `tasks/plan.md` → Decisions)

| ID | Decision | Who | Blocks |
|---|---|---|---|
| D1 | Default credit limit for new customers (recommended ₹0, which means no pay-later without a manager), and who can raise it | Owner | N2 |
| D2 | Can an invoice be cancelled after the GST return for its month is filed, or must it become a credit note? | CA | Cancel window |
| D3 | Should shipping be taxable, and at which rate? | CA | Billing |
| D4 | Cash difference needing manager approval (₹500 is hard-coded today) | Owner | N3, settings |
| D5 | Payroll rules: salary structure, overtime, advances, statutory deductions | Owner, CA | N17 |
| D6 | WhatsApp, SMS and email providers and accounts, and UPI gateway provider | Owner | N20, payments |
