# DSM-POS test report — 19 Dec 2026

## Environment

- **Backend tests:** vitest with an in-memory MongoDB replica set.
- **Live checks:** local API on port 3848 and Vite frontend on port 3847, against the Atlas **test** database `dsm_pos`.
- **No production systems were touched.** No messages or payments were sent.

## Automated

| Check | Result |
|---|---|
| Backend test suite (`npm test`) | 12 files, **71 / 71 passed** (19 Dec, after `TEMP` reset to `C:\Users\Adeeb\AppData\Local\Temp` following C: cleanup) |
| Backend typecheck (`tsc --noEmit`) | Clean |
| Frontend typecheck | Clean |
| Menu permission self-test (`deskNav.selftest.ts`) | ok |
| Production bundle contains demo passwords | No (checked with `vite build` and a search) |

### Tests added on 19 Dec

- **Idempotency:**
  - The same key with a different cart gets 409.
  - Malformed JSON gets 400.
- **Desk records:** a 70 KB record is refused. A promo code above 100% is refused, on create and on edit.
- **Customers:** an invalid email is refused; phone and GSTIN can be updated with normalization and duplicate checks.
- **Billing:** `POST /api/v1/pos/bills` without an open shift for the user returns **409 `REGISTER_CLOSED`** (`tests/catalog.pos.test.ts`).
- **Cancel:** a later cash collection and a wallet collection are reversed, the wallet is refunded, receivables net to zero, and the books balance.
- **Exchange:**
  - On an unpaid bill, the due is cleared first and the original bill becomes paid.
  - The replacement bill carries the original customer.
- **Double submit:**
  - A repeated goods receipt returns the same receipt number.
  - A repeated due collection replays the first answer and posts one journal entry.

## Live API probe (local API, test database)

| Probe | Before | After |
|---|---|---|
| Malformed JSON body | 500 | 400 |
| Same idempotency key, different cart | Replayed the old bill | 409 |
| 70 KB desk record | Saved | 400 |
| Quote with quantity 1e9 | 200 | 200. Price preview only; the bill enforces stock (Low) |
| Negative expense, reversed date range | Already 400 | 400 |

## Browser recheck of the 46 QA bugs from 18 Dec

Run by [Re-verify the 46 QA bugs](2b2fe55f-1bed-4bcf-8a3e-67f4156484e5) on the local app as owner, manager and cashier, including the 390px phone layout.

**Results — all 46 original bugs fixed as of 19 Dec (end of day):**
- **Critical C1–C4 and High H1–H7:** fixed (browser recheck).
- **M6:** fixed on screen and in the API (`REGISTER_CLOSED` without an open shift).
- **M16:** fixed — Customer desk edit updates name, phone, email and GSTIN.
- **L14:** QR card overlap fixed (verified at 1024, 1366 and 1920px).
- **L15:** fixed — purchase history names the customer on both Customer desk and Customers page.
- Remaining **Medium** and **Low** items from the original list were fixed in the 18 Dec commit or the 19 Dec follow-up.

**Today's fixes, confirmed in the browser:**
- Register expected cash excludes cancelled bills.
- Cancel refunds wallet money: the wallet went ₹71 → ₹21 → ₹71.
- Exchange works on a part-paid bill.
- Label sheet prints.
- Staff invite has a branch choice.

### New bugs found by the recheck

| Severity | Bug | Status |
|---|---|---|
| Medium | A promo code with 150% off saved and made a ₹79 bill free | **Fixed:** 1–100% enforced on save and edit. Billing refuses a bad saved code |
| Medium | Customer email not validated | **Fixed**, with a test |
| Medium | Exchange replacement bill went to Walk-in | **Fixed:** the original customer is carried over, with a test |
| Medium | The bill API accepted a bill with no open register | **Fixed:** 409 `REGISTER_CLOSED`; invoices still need a shift link for full register accounting (roadmap N3) |
| Low | The GST summary tab exported the sales-by-day CSV | **Fixed:** exports GST by rate |
| Low | Purchase history did not mark cancelled bills and showed the bill total as "due" | **Fixed:** shows "Cancelled", or the real balance due |
| Low | Reports cards show ₹0 next to a date-range error; wording and labels (UPI, singular/plural, mobile menu, login demo error) | **Mostly fixed** on 19 Dec; minor polish may remain (promo save toast, a few unlabeled selects, New transfer default branch) |

**Found during the fixes:** the Customer desk profile listed bills from every branch, even for staff limited to one branch. Fixed: it now shows only bills from their branches.

### Test data left in the Atlas test database

- Bills BPL 000023–000028, four of them cancelled.
- Credit note CN-BPL/2627/0007.
- A ₹98 pay-out.
- Supplier "QA L11 Supplier".
- Paused promo code QA150.
- Customer "Unnamed customer" (9812300077).
- Registers "Owner QA3" and "Till QA2" are still open.

## Not tested

- Real scanners, printers and cash drawers. See [hardware integration](DSM_POS_HARDWARE_INTEGRATION.md).
- Load and concurrency beyond the double-click tests.
- Restoring from a backup (no real backup exists).
- Offline billing on a real network outage.
