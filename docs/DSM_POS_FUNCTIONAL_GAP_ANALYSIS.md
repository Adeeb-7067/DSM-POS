# DSM-POS functional gap analysis

Each row follows the brief's format:
- **Problem:** what is wrong or missing, found by the audit.
- **Improvement:** the change that fixes it.
- **Benefit:** what the business gains.
- **Dependency:** what it needs first.
- **Status:** where the work stands.

Status values:
- **Done:** fixed and tested on 19 Dec.
- **Planned:** in the [roadmap](DSM_POS_IMPLEMENTATION_ROADMAP.md) or `tasks/todo.md`.
- **Decision:** waiting for an owner or CA decision.

The full per-module list is in the [module matrix](DSM_POS_MODULE_MATRIX.md).

| Module | Problem | Improvement | Benefit | Dependency | Status |
|---|---|---|---|---|---|
| Invoices | Cancel left later collections in the books | Reverse each collection and refund the wallet on cancel | Receivables and cash stay true | – | Done (test) |
| Invoices | Exchange on a part-paid bill failed | Clear the due first, credit only the remainder | Exchanges work for credit customers | – | Done (test) |
| Registers | Expected cash counted cancelled bills | Exclude cancelled bills | The drawer matches the books | – | Done |
| Platform | A reused bill key with a different cart replayed the old bill | Body hash on idempotency keys | A wrong bill is never printed | – | Done (test, live) |
| Labels | Printing gave a blank page | Print CSS for `#label-sheet` | Labels can be printed | – | Done (code) |
| Staff | Every invite got all branches | Branch choice on invite | Branch isolation | – | Done (typecheck) |
| Promo codes | A 150% code saved and made bills free | Limit to 1–100% | No give-away bills | – | Done (test) |
| Exchange | Replacement bill went to Walk-in | Carry the original customer | Customer history and dues stay correct | – | Done (test) |
| POS | Bill API accepted bills with no open register | Require open shift; then link invoice to shift (N3) | Register totals are complete | D4 | Shift required (**done**); shift link (**planned**) |
| Customers | Credit limit cannot be set; pay-later is unlimited | Credit limit and terms, enforced | Bad-debt control | D1 | Decision |
| Purchasing | No supplier payments; payables only grow | Supplier bills and payments, supplier ledger | True payables | – | Planned (Task 18) |
| Purchasing | Goods receipt, transfer, return and collect had no double-submit guard | Idempotency keys | No double stock or double money | – | Done (replay tests) |
| Registers | Pay in/out and over/short are not in the books | Journals, shift id on invoices | Cash book is true | D4 | Planned (N3) |
| Accounting | No equity, balance sheet or period lock | Chart extension, statements, lock | Month-end close | – | Planned (N14) |
| Accounting | No customer or supplier statements | Statements from the journal | One source of truth | – | Planned (N15) |
| Warehouse orders | Stock leaves with no invoice or COGS | Challan or invoice and COGS journal | Inventory account stays true | – | Planned (N10) |
| Catalog | Only 100 products load on pickers | Server search and paging | Works with the full catalog | – | Planned (N6) |
| Quotes / POs / promos | Generic records, no validation | Per-kind schemas, then real models | Data integrity | – | Planned (N9) |
| Approvals | Approval permissions defined but unused | Approval queue wired to actions | Control without phone calls | – | Planned (N16) |
| HR | Free-text attendance and payroll | Linked attendance, leave, payroll | Salary accuracy | D5 | Decision |
| Customer desk | No repairs or warranty | Job cards, warranty by serial | Service tracking | – | Planned (N18) |
| Notifications | Outbox unused | Events and handlers | Reminders without manual checks | D6 | Decision |
| Backup | `/desk/backup` is not a backup | Scheduled dump and tested restore | Business continuity | – | Planned (N19) |
| Hardware | No device registry, ESC/POS or drawer | Registry, test page, print bridge | Counter reliability | Pilot devices | Blocked |
