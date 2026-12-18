# Implementation Plan: DSM-ready

Merged on 16 Dec 2026 from two sources, both checked against the code that day:

- the code review and roadmap from earlier that day
- *DSM Electro POS and ERP delivery plan, V2* (35-page PDF, 16 Dec 2026), which reviewed the screens but did not test the API, the books, or real hardware

Details for each task are in [todo.md](todo.md).

## Goal

The app is complete for DSM when all three branches run on it for a full month and these checks hold every day:

| Check | Who confirms it |
|---|---|
| Each shift closes with counted cash matching expected cash, or the difference is explained and approved | Branch manager |
| The owner's figures agree on every screen for the same branch and period | Owner |
| The accountant takes the GSTR-1 and GSTR-3B figures from the app without retyping | Accountant |
| After a physical count, stock matches the shelf, or every difference is approved | Warehouse |
| No duplicate bills, no lost bills, and no customer asked to pay twice, even when the internet or the printer fails | Cashier |

Anything that does not help one of these checks waits until after rollout.

## How we work

1. **Fix trust before adding features.** Wrong totals and records cashiers should not see come first. One wrong number on day one costs more trust than any missing feature.
2. **Decide before building.** Each task lists the decisions it needs (see Decisions). A task waiting for a decision is marked blocked. Nobody guesses a policy in code.
3. **A task is done when someone has seen it work, not when the code is merged.** Tick a box only with evidence: a passing test, or a recorded check at the counter with the tester, device, and date.
4. **Use the hardware the simple way first.** A USB scanner in keyboard mode and browser printing need no new code. Add device integrations only after the pilot shows a need.
5. **One list of permissions.** The sidebar, the page routes, and the server read the same permission for each screen and each record type. Hiding a link is not access control.
6. **Go live early in one place.** The Bhopal pilot starts after Release 1, while Release 2 is built. Month-end and GST work then gets checked against real bills.

## Overview

| Release | What changes for the shop | Exit gate | Rough size, one developer |
|---|---|---|---|
| 0. Fix and confirm | No one sees data they should not. Every report agrees for the same branch and period. Offline bills are safe | Tests and typecheck pass. Decisions recorded | 1–2 weeks |
| 1. Bhopal pilot counter | Shifts with cash count, PIN sign-in, discount approval, exchanges, safe scanning and printing | Counter checks T01–T06 pass at a test register, then 3 days in a row reconcile | 3–4 weeks |
| 2. Month-end and GST | GSTR-1 and GSTR-3B figures, supplier bills and payments, receipts across dues, cash book, tax invoice for transfers to Nagpur | The CA checks one real pilot month | 3–4 weeks |
| 3. Stock and receiving | Partial and damaged receipts, transfer differences, approved counts, reorder with lead time, damaged write-off, transfer requests | A full count of one location matches. The nightly check is clean | 3–4 weeks |
| Later | Website, sales orders, CRM, repairs, HR, rules, owner app, SaaS | Each one estimated on its own | Not scheduled |

About 10 to 14 weeks for one developer, or roughly half that with two. These are planning guesses. Re-plan at every exit gate.

## Rollout

1. **Bhopal, one counter**, after Release 1 passes T01–T06 on a test register. Run it alongside the current system and compare the day-end totals each evening. Add the other Bhopal counters after 3 reconciled days in a row.
2. **Indore**, after the CA has checked the first pilot month (Release 2). Indore shares Bhopal's GSTIN, so its GST figures are already in that check.
3. **Nagpur**, after Task 21. Its transfers cross a state line and need a tax invoice.

Before each branch goes live: clean duplicate SKUs, count opening stock by location, load customer and supplier balances, and rehearse restoring a backup into a separate copy.

## Architecture Decisions

- Keep the rules that already hold: money in integer paise, stock changes only through the inventory ledger, one transaction and one balanced journal per event, and an Idempotency-Key on anything a double click or a retry could repeat.
- Reports read the saved invoices, credit notes, receipts, and journals for a branch and a date range. They never keep a second copy of the numbers, and they never stop at a fixed row count. A date range means India days, with the financial year starting on 1 April (`backend/src/core/time.ts`).
- GST figures are grouped by GSTIN, not by branch. Bhopal and Indore file together. Nagpur files on its own.
- Read access to desk records is checked per record type on the server, the same way writes already are.
- During the pilot, the counter keeps a cart through a refresh or a dropped connection. Only full-payment cash, UPI, or card bills with no serial items queue offline. Credit, serial, and return actions wait for the connection.
- A shift's expected cash comes from the cash on invoices, credit notes, due collections, and paid-in or paid-out entries between the shift's open and close times. There is no separate cash ledger.
- A transfer between branches with different GSTINs gets a tax invoice with IGST. Between branches with the same GSTIN it stays a delivery challan.
- The QR on a label holds only the code, never a price. A price change keeps the same label.
- GST exports produce data for the CA or the government's offline tool. The app makes no calls to the GST portal or to a payment provider during the pilot.

## Already built

From the 15 Dec plan and earlier work:
- Serial units: one label per unit, sold once
- Price list editing, capped at MRP
- Trial balance, profit and loss, and balance sheet from posted journals
- Quotes and purchase orders with several lines, converted or received once
- Employee record and one attendance per person per day
- Offline bill queue reusing the Idempotency-Key (narrowed in Task 5)
- E-invoice JSON payload, with no portal call
- Warehouse orders: reserve, pick, pack, ship, and kits

## Task List

### Release 0: Fix and confirm
- [x] Task 1: Cashiers can read only the desk records their role allows
- [x] Task 2: Every page checks the same permission as its menu link
- [x] Task 3: Reports follow the chosen branch, and "Start purchase order" opens purchase orders
- [x] Task 4: Reports count every bill in a chosen date range
- [x] Task 5: Offline billing is safe for the pilot
- [x] Task 6: The stock check runs every night
- [ ] Task 7: Record the pilot decisions and bring the status docs up to date

### Checkpoint: Release 0
- [ ] A cashier gets a refusal for salary, payroll, bank, and expense records, and for the purchase order page
- [ ] Bhopal's stock value is the same on the dashboard, the reports screen, and the export
- [ ] A month with more than 1,000 bills shows the full GST total
- [ ] `npm test`, `npm run test -w frontend`, and `npm run typecheck` pass

### Release 1: Bhopal pilot counter
- [x] Task 8: Open and close a shift with a cash count, paid-in, and paid-out
- [x] Task 9: A cashier signs in on the counter with a PIN
- [ ] Task 10: A manager approves a bigger discount at the counter
- [ ] Task 11: Counter safety: scanning never pays, carts survive a refresh, and reprints never rebill
- [ ] Task 12: Exchange: take one item back and sell another in one step
- [ ] Task 13: The receipt and the A4 tax invoice print correctly on the shop's printers
- [ ] Task 14: Set up and test a scanner without changing stock
- [ ] Task 15: Pass the counter checks T01–T06

### Checkpoint: Release 1
- [ ] T01–T06 recorded as passed, with tester, device, browser, and date
- [ ] Three days in a row at the pilot counter: no duplicate bills, no unexplained stock difference, journals balance, cash differences explained
- [ ] Tests and typecheck pass

### Release 2: Month-end and GST
- [ ] Task 16: GSTR-1 figures for one GSTIN and one month
- [ ] Task 17: GSTR-3B summary for one GSTIN and one month
- [ ] Task 18: Record supplier bills, pay suppliers, and see what is owed to each one
- [ ] Task 19: One customer payment clears several dues, oldest first
- [ ] Task 20: Cash book, bank book, and day book for a date range, with CSV export
- [ ] Task 21: A transfer to a branch with a different GSTIN issues a tax invoice

### Checkpoint: Release 2
- [ ] The CA checks the first pilot month's GSTR-1 and GSTR-3B figures against their own working
- [ ] Trial debit equals trial credit after a month of bills, receipts, returns, transfers, and supplier payments
- [ ] Tests and typecheck pass

### Release 3: Stock and receiving
- [ ] Task 22: Receive a purchase order in parts, with good, damaged, and missing counts
- [ ] Task 23: Receive a transfer with damaged or missing units
- [ ] Task 24: A stock count waits for a manager's approval, with an optional blind count
- [ ] Task 25: Reorder suggestions with lead time, safety stock, stock on the way, and pack size
- [ ] Task 26: Write off damaged stock
- [ ] Task 27: A branch requests a transfer, and the warehouse approves and sends it

### Checkpoint: Release 3
- [ ] Order 10, receive 8 good and 1 damaged: 8 become sellable, 1 damaged, 1 still expected
- [ ] Ship 10, receive 8 good and 2 damaged: the destination gains 8 sellable and 2 damaged, and company stock is unchanged
- [ ] A full count of one location ends with the app matching the shelf, and the nightly check is clean
- [ ] Tests and typecheck pass

### Later, not scheduled

Each item is estimated and approved on its own when the business needs it.

- **Selling:** sales orders with advances and partial delivery, versioned quotes, promo rules (dates, caps, usage limits), vouchers and store credit, loyalty
- **Fulfilment:** website order import and stock sync. Separate "packed" from "dispatched" stock (needs the packing decision below)
- **Customers:** CRM pipeline, repair centre and warranty claims, SMS or WhatsApp messages
- **Staff:** shift rosters, leave, payroll export. Statutory payroll stays with a payroll professional
- **Control:** an approval rule builder, ABC classes, stock ageing, supplier reliability, forecasting once four weeks of reliable history exist
- **Hardware:** cash drawer pulse, card or UPI terminal integration, customer display, label printer calibration, silent printing through a local service
- **Owner:** mobile app, a read-only AI assistant over reports
- **Compliance:** e-invoice IRN if turnover crosses the limit, e-way bill for inter-state goods above ₹50,000. Confirm both with the CA
- **Full offline billing,** with register-specific numbering
- **Selling the software to other companies (SaaS):** a separate business decision, not part of DSM's rollout

## Decisions

Each decision blocks the tasks listed. Record the answer and the date here.

| Decision | Who decides | Blocks | Answer |
|---|---|---|---|
| Pilot counter and target go-live date | Owner | Release 1 | |
| Scanner, receipt printer, and A4 printer models at the pilot counter | Owner, Bhopal manager | Tasks 13, 14 | |
| Offline policy for the pilot (recommended: full-payment cash, UPI, card, no serial items) | Owner | Task 5 | |
| Discount limit per role, and who approves above it | Owner | Task 10 | |
| Cash difference that needs a manager's approval at shift close | Owner | Task 8 | |
| Return and exchange policy: days allowed, refund method | Owner | Task 12 | |
| Who signs off the daily close | Owner | Task 15 | |
| GST data format: Excel, CSV for the offline tool, or JSON | CA | Task 16 | |
| Transfer value for Nagpur: average cost or a set transfer price | CA | Task 21 | |
| Default supplier lead time and pack sizes | Purchase manager | Task 25 | |
| When stock leaves: at packing or at dispatch | Owner, warehouse | Later | |
| Is turnover above the e-invoice limit? | CA | Later | |

## Pilot measures

Collect a baseline from the current system first, then compare:
- 95% of routine five-item carts ready for payment within 30 seconds, not counting customer delay
- Scan feedback within 300 ms for 95% of scans on the pilot network
- Rejected valid labels and cart corrections, counted per device
- At daily close: zero duplicate invoices, zero unexplained stock differences, balanced journals, no unexplained cash difference, and no payment pending more than 15 minutes

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Staff see data their role should not | High | Tasks 1 and 2 first. Test the cashier role against every record type and route. |
| GST figures are wrong or unusable for the CA | High | Ask for the format before Task 16. The CA checks a real pilot month before Indore opens. |
| A pilot bill is lost or posted twice offline | High | Task 5 narrows the queue and shows refused bills. Every retry reuses the original Idempotency-Key. |
| A shift's expected cash misses refunds, collections, or paid-outs | High | Test all of them in one shift (Task 8) and in T04. |
| Hardware behaves differently from the manual | Medium | Task 14 records a test scan per device. Order more hardware only after the pilot counter passes. |
| Reports get slow without the row cap | Medium | Total in MongoDB with a branch and date filter and an index. Do not load every invoice into memory. |
| The scope grows back to the full 28-module plan | Medium | Anything not tied to a goal check goes to Later and is approved on its own. |
| Time estimates are wrong | Medium | Re-plan at every exit gate. |
