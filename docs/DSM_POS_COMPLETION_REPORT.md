# DSM-POS completion report — Phase 0 and Phase 1 (first pass), 19 Dec 2026

## Verdict

**The counter can run a pilot once the decisions below are made and the counter checks pass on real devices.** It is not yet a complete ERP:
- Supplier payments, statements, period close, HR and payroll, repairs, notifications and device integration are still missing.
- These gaps are listed in the [module matrix](DSM_POS_MODULE_MATRIX.md) and scheduled in the [roadmap](DSM_POS_IMPLEMENTATION_ROADMAP.md).

## Delivered

### Audit documents (`docs/`)

There are 14 documents:
- [System audit](DSM_POS_SYSTEM_AUDIT.md)
- [Module matrix](DSM_POS_MODULE_MATRIX.md)
- [Functional gaps](DSM_POS_FUNCTIONAL_GAP_ANALYSIS.md)
- [Manual activity](DSM_POS_MANUAL_ACTIVITY_ANALYSIS.md)
- [Business workflows](DSM_POS_BUSINESS_WORKFLOWS.md)
- [Automation matrix](DSM_POS_AUTOMATION_MATRIX.md)
- [Database review](DSM_POS_DATABASE_REVIEW.md)
- [API documentation](DSM_POS_API_DOCUMENTATION.md)
- [Permissions matrix](DSM_POS_PERMISSIONS_MATRIX.md)
- [Hardware integration](DSM_POS_HARDWARE_INTEGRATION.md)
- [Roadmap](DSM_POS_IMPLEMENTATION_ROADMAP.md)
- [Test report](DSM_POS_TEST_REPORT.md)
- [Security review](DSM_POS_SECURITY_REVIEW.md)
- This report

`PROJECT_STATUS.md` now points here.

### Fixes, each with evidence

| Area | Change | Evidence |
|---|---|---|
| API | Malformed JSON gives 400 and an oversized body gives 413, instead of 500 | Test and live probe |
| API | An idempotency key reused with a different body is refused (409) | Test and live probe |
| Money and stock | Goods receipt, transfer, return and due collection are protected against double submit. The frontend keeps one key per form until the server answers | Replay tests |
| Desk records | Details capped at 64 KB | Test and live probe |
| Cancel | Reverses later collections, refunds wallet money, writes an audit row | Test and browser |
| Register | Expected cash excludes cancelled bills | Browser |
| Exchange | Works on part-paid bills. The replacement bill keeps the customer | Tests and browser |
| Returns | Bill marked paid when a return clears its due | Test |
| Promo codes | Percent off limited to 1–100 on create and edit. Billing refuses a bad saved code | Test |
| Customers | Email validated. History shows "Cancelled" and the real balance due. The Customer desk shows only bills from the user's branches | Test, typecheck |
| Reports | The GST tab exports GST by rate | Typecheck |
| Products | QR card no longer overlaps the price fields | Measured at 1024, 1366 and 1920px |
| Labels | Label sheet prints | Browser |
| Staff | Branch access chosen on invite | Browser |
| Login | Demo accounts shown in development builds only | Production bundle checked |
| Registers | `POST /api/v1/pos/bills` requires an open shift (`REGISTER_CLOSED`) | Test (71-suite green) |
| Customers | Edit customer: name, phone, email, GSTIN | Test + UI |

### The 46 QA bugs from 18 Dec

**All 46 are fixed** (browser recheck plus follow-up on 19 Dec): M6 API register check, M16 full customer edit, L14 QR overlap, and the rest per the [test report](DSM_POS_TEST_REPORT.md).

## Still open (Phase 1)

- **Invoices are not linked to the open shift register** (only “must have an open shift” is enforced). Pay-in/out and over/short still need journals and shift linkage (roadmap N3).
- **Audit rows are missing** for collections, returns, transfers and desk record edits (N4).
- **The wallet has no movement ledger** (N5).
- **Product pickers load only 100 products** (N6).
- **Shared secrets must be rotated before go-live** (security S9). These are the JWT secrets and PIN pepper pasted into chat on 18 Dec.
- **Low-severity UI items** from the recheck (see the test report).

## Decisions needed before the next phase

1. **Default customer credit limit.** Today pay-later sales have no limit. The recommendation is ₹0 unless a manager approves.
2. **Cancelling after GST filing.** Can a bill be cancelled after its month's GST return is filed, or must it become a credit note? (CA)
3. **Cash difference needing a manager.** It is ₹500 today, hard-coded.
4. **Payroll rules** (owner and CA).
5. **Providers.** WhatsApp, SMS, email and a UPI gateway.
6. The open decisions in `tasks/plan.md` → Decisions: pilot counter and date, device models, return policy, GST export format.

## Not done, by design

- No production deploy.
- No destructive migration.
- No external messages or payments.
- No changes to pos.dsmonline.in.
