# DSM Enterprise — project status

> **Superseded on 19 Dec 2026.** The current audit is in [`docs/DSM_POS_SYSTEM_AUDIT.md`](docs/DSM_POS_SYSTEM_AUDIT.md), with the per-module status in [`docs/DSM_POS_MODULE_MATRIX.md`](docs/DSM_POS_MODULE_MATRIX.md) and the plan in [`docs/DSM_POS_IMPLEMENTATION_ROADMAP.md`](docs/DSM_POS_IMPLEMENTATION_ROADMAP.md). The text below is kept for history.

Checked against the code on 11 Dec 2026.

**Overall: about 40% of the specified operating system is built.**

The shop can sign in, sell, hold a bill, split a payment, sell on credit, print a tax invoice, take a return, collect a due, receive purchases, adjust or mark stock damaged, transfer stock between locations, change a price, add a customer, and read sales, GST, dues, stock value, journals, and the audit log. Website sync, HR, projects, quotations, purchase orders, and full financial statements are still missing. This is not a finished, bug-free product.

The percentage is an estimate of the written specification, not a count of lines. A module marked partial has working pieces and missing pieces, listed below.

| # | Module | Status | Rough share done |
|---|---|---|---|
| 01 | Business dashboard | Partial | 45% |
| 02 | Branch and location management | Partial | 55% |
| 03 | POS and retail billing | Partial | 60% |
| 04 | Product management | Partial | 50% |
| 05 | QR and barcode management | Partial | 40% |
| 06 | Inventory and warehouse | Partial | 55% |
| 07 | Stock transfers | Partial | 45% |
| 08 | Purchase and suppliers | Partial | 35% |
| 09 | Sales management | Partial | 40% |
| 10 | Wholesale and B2B | Seed only | 5% |
| 11 | Pricing management | Partial | 35% |
| 12 | Customer and CRM | Partial | 40% |
| 13 | Payment management | Partial | 40% |
| 14 | Accounting and finance | Partial | 35% |
| 15 | GST and tax | Partial | 55% |
| 16 | Approvals and notifications | Partial | 15% |
| 17 | Website integration | Platform only | 5% |
| 18 | HRM and employees | Not started | 0% |
| 19 | Project management | Not started | 0% |
| 20 | Reports and analytics | Partial | 35% |
| 21 | Administration and security | Partial | 65% |

## What works today

- Password login, refresh sessions, lockout after five failures, and PIN login on the API. The login screen uses email and password.
- Twelve default roles. Seeded logins exist for Owner, Bhopal manager, Bhopal cashier, warehouse, and accountant.
- Branch scope. A Bhopal cashier cannot open Indore or Nagpur data.
- Branches Bhopal, Indore, and Nagpur, each with Store Floor, Warehouse, and Damaged. Bhopal and Indore share a Madhya Pradesh GSTIN. Nagpur has a Maharashtra GSTIN.
- Product catalog with categories, brands, variants, SKU, HSN, GST rate, MRP, and selling price. Cost is hidden unless the role can see it.
- One DSM QR per stock item. A price change keeps the same code. The product screen can draw that QR.
- Price lookup for channel, dealer, and quantity tiers. Selling price is capped at MRP. There is no pricing screen.
- GST calculation for inclusive retail prices and exclusive prices. Same state uses CGST and SGST. Another state uses IGST.
- Stock balances, an insert-only ledger, and weighted average cost. Two sales cannot both take the last units.
- A POS bill recalculates price and tax on the server, writes a gapless invoice number, deducts stock, records cash, UPI, or card, and posts a balanced journal. The same Idempotency-Key returns the same bill.
- A cashier discount above the role limit is rejected.
- Dashboard figures come from saved bills and stock: today’s sales, invoice count, average bill, margin, cash, stock value, branch split, a 14-day line, low stock, and recent bills.
- Screens in use: sign-in, dashboard, POS, products, inventory, invoices, invoice print and return, customers, branches, purchases, transfers, reports, books, and staff.
- A bill can be held and recalled, split across two payments, or left partly unpaid when a customer phone is given.
- Goods receipt adds stock and credits the supplier. A transfer leaves stock in transit until the destination receives it.
- A return puts stock back, writes a credit note, and cannot return the same quantity twice.

## What each module still needs

### 01 Business dashboard
Done: live totals, branch comparison, stock value, cash, low-stock count, recent bills, branch filter.

Missing: date-range filter, click-through from a number to its documents, customer dues, pending purchase approvals, and transfers in transit. Those last items have no records because those modules are not built.

### 02 Branch and location management
Done: create and list branches and locations, GSTIN validation, default locations, and staff limited to assigned branches.

Missing: bins and racks, assigning a manager from the screen, quarantine as a working location, and closing a branch only when stock and open documents are zero.

### 03 POS and retail billing
Done: scan or search, cart and quantity, optional customer phone, server price and GST, discount cap, cash, UPI, card, change, and a receipt on screen.

Missing: cashier PIN screen, shift open and close, cash reconciliation, manager PIN for a higher discount, hold and recall, split payments, credit sales, returns and exchanges, 80 mm receipt layout, A4 GST invoice, draft autosave, and offline billing.

Serial-tracked items cannot be sold until goods receipt creates a unit label.

### 04 Product management
Done: add and list products, categories, brands, variants, SKU, HSN, GST, MRP, selling price, and search by name, SKU, or code.

Missing: edit and archive screens, images, specifications, datasheets, units beyond the default, price-history screen, duplicate warnings in the UI, and Excel or CSV import.

### 05 QR and barcode management
Done: automatic product QR, resolve by code, and QR replace on the API.

Missing: manufacturer barcode screen, unit QR for serial items, label templates, single and bulk printing, reprint history, and a print log screen.

### 06 Inventory and warehouse
Done: on hand, available, reserved, in transit, and damaged on the stock screen. Ledger movements are listed. Reconciliation can compare ledger sums with balances. Nightly job is not scheduled.

Missing: adjustments, physical counts, blind counts, bins, reservations UI, damaged-stock workflow, reorder suggestions, and ageing reports.

### 07 Stock transfers
Not started. No request, approval, dispatch, receipt, challan, or transfer invoice.

### 08 Purchase and suppliers
Not started. No suppliers, purchase orders, goods receipt, supplier bills, or purchase returns.

### 09 Sales management
Done: POS invoices are saved and listed.

Missing: quotations, sales orders, stock allocation, delivery challan, sales returns, credit notes, and collection against an invoice.

### 10 Wholesale and B2B
A dealer price list is seeded. There is no enquiry, quotation version, bulk order, partial dispatch, advance adjustment, or back-order screen.

### 11 Pricing management
Done on the server: branch and channel prices, dealer group, quantity tiers, and the MRP cap.

Missing: a screen to edit price lists, customer-specific prices, effective-date editing, and below-cost approval.

### 12 Customer and CRM
Done: list customers, create a customer on the API, and find or create by phone when a bill is saved.

Missing: full profiles, groups screen, leads, pipeline, follow-ups, communication log, purchase history, returns history, complaints, and a 360° view.

### 13 Payment management
Done: a bill can be paid by cash, UPI, or card. The payment is stored on the invoice.

Missing: split payments on the screen, bank transfer, cheque, store credit, Razorpay, refunds, supplier payments, and bank matching.

### 14 Accounting and finance
Done: a small chart of accounts, cash accounts per branch, and a balanced journal when a POS bill is saved, including cost of goods at weighted average cost.

Missing: general ledger, trial balance, profit and loss, balance sheet, day book, cash book, bank book, periods screen, expenses, and ageing reports.

### 15 GST and tax
Done: CGST, SGST, IGST, inclusive and exclusive calculation, GSTIN format check, and the tax split stored on the invoice.

Missing: HSN reports, B2B and B2C summaries, input and output GST ledgers, credit and debit notes, tax-rate history, GST export, and e-invoice or e-way bill hooks on documents.

### 16 Approvals and notifications
Done: a discount above the cashier limit is refused. Audit rows are written for key actions.

Missing: approval queue, manager PIN overlay, configurable rules, and notifications for low stock, transfers, overdue payments, and cash variance.

### 17 Website integration
An outbox exists for later side effects. There is no website API, HMAC auth, product or stock sync, or order import.

### 18 HRM and employees
Not started. The specification places this in a later phase. Statutory payroll is out of scope.

### 19 Project management
Not started. The specification places this in a later phase.

### 20 Reports and analytics
Done: the dashboard overview.

Missing: sales, inventory, purchase, financial, GST, payment, POS, and audit reports, plus CSV or Excel export and print.

### 21 Administration and security
Done: roles and permissions, branch scope, password hashing, session rotation, audit writes, document numbers, idempotent bills, and transaction rollback on failure.

Missing: settings screens for users, roles, and the audit log. Closing a branch does not yet check stock.

## Tests

The last full run passed 38 server tests covering login, branch scope, GST cases, stock races, ledger immutability, idempotent bills, balanced journals, goods receipt, a branch transfer, a credit sale, and a return that cannot be repeated. That does not prove the unfinished modules, and it does not prove the screens are free of bugs.

## Running copy

The app used in this workspace listens at http://localhost:3847, with the API on port 3848. The database behind that copy is temporary and is empty again when the process stops.
