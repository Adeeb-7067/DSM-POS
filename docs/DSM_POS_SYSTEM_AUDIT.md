# DSM-POS system audit

Audited 19 Dec 2026 against commit `4d008c3` plus the working-tree fixes listed at the end.
Method: three code audits (frontend, backend and database, business workflows), a hostile API probe against the running API on the Atlas test database, and a browser QA pass by role.

Related documents in this folder:
- [Module matrix](DSM_POS_MODULE_MATRIX.md)
- [Functional gap analysis](DSM_POS_FUNCTIONAL_GAP_ANALYSIS.md)
- [Business workflows](DSM_POS_BUSINESS_WORKFLOWS.md)
- [Database review](DSM_POS_DATABASE_REVIEW.md)
- [API](DSM_POS_API_DOCUMENTATION.md)
- [Permissions](DSM_POS_PERMISSIONS_MATRIX.md)
- [Security](DSM_POS_SECURITY_REVIEW.md)
- [Automation](DSM_POS_AUTOMATION_MATRIX.md)
- [Manual activity](DSM_POS_MANUAL_ACTIVITY_ANALYSIS.md)
- [Hardware](DSM_POS_HARDWARE_INTEGRATION.md)
- [Roadmap](DSM_POS_IMPLEMENTATION_ROADMAP.md)
- [Test report](DSM_POS_TEST_REPORT.md)
- [Completion report](DSM_POS_COMPLETION_REPORT.md)

## Verdict

The core counter is sound and can run a supervised single-counter pilot:
- sale
- stock
- GST
- journal
- return
- due collection

It is **not yet the full business operating system** the brief describes. Roughly:

| Area | State |
|---|---|
| POS sale, GST invoice, stock deduction, balanced journal, idempotent bill | Verified and working |
| Returns, credit notes, exchanges, due collection, invoice cancel | Working after today's fixes (see below) |
| Inventory ledger, transfers, goods receipt, adjustments, nightly stock check | Working, single-line documents only |
| Registers (shifts) | Working, but not linked to invoices and no journal for pay-in/out or over/short |
| Purchase orders, quotes, promos, supplier returns | Partial: stored as generic "desk records" with little logic |
| Accounting | Partial: trial balance and journals only. No equity, balance sheet, period lock, supplier payments or customer statements |
| HR, office, customer desk | Partial: free-text records only. No leave, payroll calculation, repairs or warranty |
| Automation, notifications, approvals queue | Missing: the outbox exists but nothing emits or handles events |
| Hardware | Keyboard-wedge scanner and browser printing only. No device registry, ESC/POS or cash drawer |
| Integrations (WhatsApp, SMS, email, UPI gateway, e-invoice IRP) | Missing |

## Foundations that are right and must be kept

- **Money:** every amount is an integer in paise.
- **Insert-only ledgers:** the stock ledger, journals, price history and audit log cannot be edited.
- **Numbering:** gapless GST invoice numbers come from a counter inside the same transaction.
- **Bills:**
  - Prices and tax are recalculated on the server.
  - Stock is guarded atomically, so two counters cannot sell the last unit.
  - The idempotency key stops a double-click from creating two bills.
- **Access:** branch scope and role permissions are enforced on the server, not only in the menu.

## Highest risks (open)

1. **Unlimited credit.** Nothing ever sets `creditLimitPaise`. Anyone with `sales.invoice.create` can bill unlimited pay-later. This needs a business policy decision.
2. **No supplier payments.** The payables account only ever grows.
3. **No double-submit guard** on goods receipt, due collection, returns and transfers.
4. **Desk records:** quotes, purchase orders, payroll and others live in one schema-less collection with no per-type validation and no audit on edits.
5. **The backup endpoint is not a backup**, and it exposes payroll records to anyone with export permission.
6. **The media file route needs no sign-in.**
7. **Ten permissions are defined but never enforced**, including every approval permission.
8. **Only the first 100 products load** on catalog-driven screens.

## Fixed during this audit (19 Dec)

| Fix | Evidence |
|---|---|
| Malformed JSON returned 500, now 400 | Live API probe and test |
| Same idempotency key with a different cart replayed the old bill, now 409 | Live API probe and test |
| Desk record details were unbounded (2 MB accepted), now capped at 64 KB | Live API probe and test |
| Cancelling an invoice left later collections booked (receivable went negative, wallet money lost) | Test `refunds later collections and wallet money when an invoice is cancelled` |
| Shift expected cash counted cancelled bills | Code fix; covered by the shift summary query |
| Exchange on a part-paid bill could not balance its journal | Test in `exchanges one item for another` |
| A return that cleared the due left status `partially_paid` | Same test (status `paid`, balance 0) |
| Invoice cancel wrote no audit row | Code fix |
| Label sheets printed blank | Print CSS includes `#label-sheet` |
| Staff invite always granted all branches | Invite form has a branch-access choice |
| Earlier on 18 Dec: register PIN approval, wallet cap, cancel confirm, mobile drawer, menu-permission alignment, salesperson rule, and others | Commit `4d008c3` |
