# DSM-POS module matrix

Status key:
- **Working:** verified end to end in code and in a test or browser check.
- **Partial:** some of the module works and some is missing.
- **Thin:** only a generic record or a screen, with no business logic.
- **Missing:** not built.
- **Blocked:** needs hardware, credentials or a business decision.

The priority (P1 to P4) is the roadmap phase from [the roadmap](DSM_POS_IMPLEMENTATION_ROADMAP.md).

| ID | Module | Route | Status | What works | Main gaps | Priority |
|---|---|---|---|---|---|---|
| M01 | Dashboard | `/` | Partial | Live sales, bills, average bill, margin, 14-day chart, branch split, low stock, recent bills, alerts. A simple view for users without report access | No date range. Drill-down only by links. Receivables ignore the selected branch. No purchases, expenses or profit-and-loss cards | P3 |
| M02 | POS billing | `/pos` | Working | Scan or search, category tiles, cart saved per user, server quote, bill and extra discount, promo code, manager PIN and reason, cash, UPI, card, bank, split payment, pay later, hold and recall, register-open check, A4 and compact print, offline queue for simple cash bills, F2, F6, F9 and F12 shortcuts | Line discount or price override, remove-line button, B2B GSTIN entry at the counter, serial picker, thermal 80 mm layout, wallet tender, product tiles beyond 100 | P1 |
| M03 | Invoices | `/invoices` | Working | List, search, detail with HSN and GST split, payments, credit notes, print, e-invoice JSON, collect a due (cash, UPI, card, wallet), partial return, cancel with reason (collections are now refunded) | Date and branch filters, paging, export, refund-method choice on a return, printable credit note, "cancelled" filter chip | P1 |
| M04 | Quotes | `/quotes` | Thin | Save as a desk record, convert to a bill once | No GST or discount in the quote total, no PDF, validity, revision or edit. Conversion re-prices and ignores the quote's discount | P3 |
| M05 | Registers | `/registers` | Partial | Open with opening cash, pay in and pay out with a reason, expected-cash breakdown, close with a counted amount, manager PIN above ₹500 difference | Not linked to invoices or the device register. Pay in or out and over/short never reach the books. Cash expenses are not subtracted. No X or Z report, no denomination count | P1 |
| M06 | Promo codes | `/promos` | Thin | Code plus percent or flat amount, pause and activate | No validity dates, usage limits, minimum bill, or branch or product scope. Uniqueness is checked only in the app. The discount is not visible in the books | P3 |
| M07 | Warehouse orders | `/warehouse` | Partial | Multi-line order, stock reserved, open to picking, packed, shipped or picked up, or cancelled | No invoice or COGS journal when stock leaves (the inventory account drifts). Order numbers look like tax invoices. No pick list or packing slip | P2 |
| M08 | Products and QR | `/products` | Working | Add and edit, variants, kits, price change with reason, QR label, MRP and zero-price guards | Paging past 100, archive, bulk edit, CSV export, price-history view, min, max and reorder fields in the UI, specifications and datasheets | P2 |
| M09 | Images | `/images` | Partial | Upload, list, filter, delete | No delete confirmation or "where used" check. Files are served without sign-in. Bytes are stored inside Mongo | P2 |
| M10 | Inventory | `/stock` | Working | Balances by bucket, adjustment and damage with a value limit, stock take, recent movements, nightly ledger check | "Low" is hard-coded as 5 or fewer. The stock take is not atomic. No bins, ageing, ABC analysis or item ledger view | P2 |
| M11 | Purchases (goods receipt) | `/purchases` | Partial | Receive one item per receipt, weighted average cost update, GRN journal, serial labels | Multi-line receipt, supplier bill number and date, partial receipt, double-submit guard | P2 |
| M12 | Purchase orders | `/orders` | Thin | Multi-line desk record, prefilled from the reorder list, receive the whole order | Approval, partial receipt, print or email, cancel, expected date. Prefilled lines have a cost of 0 | P2 |
| M13 | Suppliers | `/suppliers` | Partial | Add with name, phone and GSTIN, list | Edit, address, payables, statement, **supplier payments (missing everywhere)** | P2 |
| M14 | Supplier returns | `/supplier-returns` | Partial | Quantity checked against GRNs from that supplier, stock out, debit to the supplier in the books | Multi-line returns, document number, audit row, replacement and settlement tracking | P2 |
| M15 | Transfers | `/transfers` | Working | Dispatch to in-transit, receive at the destination | Multi-line transfers, partial receipt, cancel in transit, transfer slip, audit rows | P2 |
| M16 | Label sheets | `/labels` | Working | QR grid. Printing fixed 19 Dec | Copies per SKU, size templates, barcode formats, print history | P2 |
| M17 | Categories | `/categories` | Partial | Create top-level and sub categories, product counts | Edit, delete or merge, attribute sets, error display | P3 |
| M18 | Reports | `/reports` | Working | Sales by day, returns, dues, reorder list, GST by rate, date and branch filters, CSV | Margin by item, salesperson report, ageing, GSTR formats, scheduled reports | P3 |
| M19 | Statements | `/statements` | Partial | Product sales, top customers, credit notes, tax totals | Overlaps with Reports. CSV ignores the date range. **No customer or supplier statement** | P3 |
| M20 | Books | `/books` | Partial | Trial balance, last 30 journals, audit log | No equity or opening balances, real balance sheet, period lock, manual journal or JV date range | P3 |
| M21 | Accounts | `/accounts` | Partial | Expenses, income, bank accounts, cash and bank transfer records | Bank and cash transfers do not post. No reconciliation, chart editing or supplier payments | P3 |
| M22 | Staff | `/staff` | Working | Invite with role, PIN and (since 19 Dec) branch scope, change role, suspend | Profile edit, password or PIN reset by admin, role editor, discount limits | P1 |
| M23 | People (HR) | `/people` | Thin | Attendance, holidays, departments, salaries and payroll as free text | Attendance is not linked to users and has no times. No leave, payroll calculation, payslip or journal | P3 |
| M24 | Office | `/office` | Thin | Work board, projects, approvals, notes, calendar, documents, messages | Assignee is free text. No file upload. Approvals are not wired to any business action | P3 |
| M25 | Settings | `/settings` | Partial | Company profile, logo, invoice prefix, terms, footer, print style, salesperson toggle, default shipping, lists, CSV import, notices | Tax and number-series settings, approval thresholds (hard-coded ₹500 shift variance), provider setup, configuration history | P3 |
| M26 | Customers | `/customers` | Partial | Search, add, GSTIN, purchase history | Edit here, **credit limit and terms (cannot be set anywhere)**, address, merge, statement | P1 |
| M27 | Customer desk | `/crm` | Partial | Dues, profile edit, wallet credit (capped and confirmed), groups, tickets | Repairs, warranty, serial lookup, ticket assignment and SLA, follow-ups, wallet ledger | P3 |
| M28 | Branches | `/branches` | Working | Create, edit and delete or close branches with GSTIN | No UI to create stock locations, bins or racks | P2 |
| M29 | Physical devices | — | Missing / Blocked | Keyboard-wedge scanning, beep, counter device id for PIN login, browser print | Device registry, scanner test page, ESC/POS, cash drawer, customer display. Hardware tests are blocked until devices are available | P2 (registry), Blocked (drivers) |

Modules found in the code that are not in the brief's list:
- **Global search:** products, invoices and customers.
- **Offline POS queue.**
- **Counter PIN login.**
- **Product CSV import.**
- **Website snapshot record.**
- **Nightly stock check.**

Duplicates:
- **Books and Accounts:** the same component.
- **Registers:** shown both as a page and in the Settings lists tab.
- **Reports and Statements:** they overlap.
