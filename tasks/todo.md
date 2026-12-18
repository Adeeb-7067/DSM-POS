# Tasks: DSM-ready

The plan, the order, and why are in [plan.md](plan.md). Server tests run with `npm run test -w backend -- tests/<file>`. The frontend self-test runs with `npm run test -w frontend`. Typecheck runs with `npm run typecheck`. A file marked "new" does not exist yet.

Tick a box only with evidence: a passing test, or a recorded check with the tester, device, and date. A task blocked by a decision in plan.md waits for that decision.

---

# Release 0: Fix and confirm

## Task 1: Cashiers can read only the desk records their role allows — done

**Description:** `GET /api/v1/desk/records` only needs `organization.branch.view`, which every role has. Any cashier can list `?kind=salary`, `payroll`, `bankAccount`, `expense`, or `purchaseOrder`. Writes are already checked per record type (`RECORD_WRITE` in `backend/src/modules/desk/service.ts`). Add the same check for reads.

**Acceptance criteria:**
- [ ] A cashier listing salary, payroll, bank account, expense, or purchase order records gets a 403
- [ ] A cashier can still list promo codes (the POS reads them) and shifts (Registers lists them)
- [ ] The owner can list every record type
- [ ] An accountant can list expense and income records
- [ ] An unknown record type needs the same permission to read as it needs to write

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/desk.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** None. Do this first.

**Files likely touched:**
- `backend/src/modules/desk/service.ts`
- `backend/src/modules/desk/routes.ts`
- `backend/tests/desk.test.ts`

**Estimated scope:** Small: 3 files

## Task 2: Every page checks the same permission as its menu link — done

**Description:** `frontend/src/app/App.tsx` only checks that someone is signed in. The sidebar hides links by permission (`deskNav.ts`), but a cashier can open `/orders` by typing the address. Make each route use the permission its menu item already declares, and show a short "no access" page instead.

**Acceptance criteria:**
- [ ] A cashier who opens `/orders` sees a "no access" page, not the form
- [ ] The owner opens every page as before
- [ ] Every route in `App.tsx` has a permission entry in `deskNav.ts`, and the self-test fails if one is missing
- [ ] Bookmarked links still work for users who have the permission

**Verification:**
- [ ] Self-test passes: `npm run test -w frontend`
- [ ] Build succeeds: `npm run typecheck`
- [ ] Manual check: sign in as `bpl.cashier@dsm.test` and open `/orders`, `/people`, and `/accounts`

**Dependencies:** None

**Files likely touched:**
- `frontend/src/app/App.tsx`
- `frontend/src/lib/deskNav.ts`
- `frontend/src/lib/deskNav.selftest.ts`

**Estimated scope:** Small: 3 files

## Task 3: Reports follow the chosen branch, and "Start purchase order" opens purchase orders — done

**Description:** `stockReport` in `backend/src/modules/operations/service.ts` takes no branch, so the reports screen shows the all-branch stock value (3,76,853.40 in the demo) while Bhopal is selected. The "Start purchase order" button links to `/purchases` (goods receiving) instead of `/orders` (`frontend/src/features/ops/WorkPages.tsx`).

**Acceptance criteria:**
- [ ] With the seed data unchanged, Bhopal's on-hand value is 1,25,617.80 on both the dashboard and the reports screen
- [ ] "All branches" shows 3,76,853.40 on both
- [ ] The export matches the screen for the same branch
- [ ] "Start purchase order" opens `/orders` with the reorder items filled in
- [ ] A branch-scoped user cannot ask for another branch's report

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/warehouse.test.ts`
- [ ] Build succeeds: `npm run typecheck`
- [ ] Manual check: as the owner, switch between Bhopal and All branches on the dashboard and the reports screen

**Dependencies:** None

**Files likely touched:**
- `backend/src/modules/operations/service.ts`
- `backend/src/modules/operations/routes.ts`
- `frontend/src/features/ops/WorkPages.tsx`
- `frontend/src/features/desk/DeskPages.tsx`
- `backend/tests/warehouse.test.ts`

**Estimated scope:** Medium: 5 files

## Task 4: Reports count every bill in a chosen date range — done

**Description:** `reports()` in `backend/src/modules/desk/service.ts` reads only the latest 1,000 invoices, so a busy month shows GST totals that are too low, with no warning. Add a from and to date to the sales, GST, and books reports. Add up the totals in MongoDB for that branch and range instead of loading rows.

**Acceptance criteria:**
- [ ] With 1,001 invoices in one month, the GST total equals the sum of all 1,001
- [ ] A from and to date limits every report to those India days
- [ ] Cancelled invoices stay out of the totals
- [ ] A branch-scoped user still sees only their branches

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/desk.test.ts`
- [ ] Build succeeds: `npm run typecheck`
- [ ] Manual check: pick last month on the reports screen and compare one day with the invoice list

**Dependencies:** Task 3, which adds the branch filter this task extends with dates

**Files likely touched:**
- `backend/src/modules/desk/service.ts`
- `backend/src/modules/desk/routes.ts`
- `backend/src/modules/operations/service.ts`
- `backend/src/modules/sales/model.ts`
- `frontend/src/features/desk/DeskPages.tsx`
- `frontend/src/features/ops/WorkPages.tsx`
- `backend/tests/desk.test.ts`

**Estimated scope:** Medium: 5-7 files

## Task 5: Offline billing is safe for the pilot — done in code, manual check still open

**Description:** When the API cannot be reached, the counter queues every bill, including credit and serial sales. When a queued bill is refused later, it is deleted without telling anyone (`frontend/src/features/pos/PosPage.tsx`). For the pilot, queue only bills that are safe to post later, and keep refused bills on screen.

**Acceptance criteria:**
- [ ] Offline, a fully paid cash, UPI, or card bill with no serial items is queued, as today
- [ ] Offline, a credit, part-paid, or serial bill is not queued. The cart stays, with a message to wait for the connection
- [ ] A queued bill the server refuses moves to a "needs attention" list with the server's reason
- [ ] The cashier can retry a refused bill with its original Idempotency-Key, or discard it with a reason
- [ ] The POS shows how many bills are queued and how many need attention

**Verification:**
- [ ] Build succeeds: `npm run typecheck`
- [ ] Manual check: stop the API and complete a cash bill. Sell the last unit from another counter. Start the API, open POS, and see the refused bill with its reason

**Dependencies:** The offline policy decision in plan.md

**Files likely touched:**
- `frontend/src/features/pos/PosPage.tsx`

**Estimated scope:** Small: 1 file

## Task 6: The stock check runs every night — done

**Description:** `reconcile()` in `backend/src/modules/inventory/service.ts` compares each stock balance with the sum of its ledger rows, but nothing calls it. Run it once a day after closing time, India time. Write the result to the audit log so the owner can see it.

**Acceptance criteria:**
- [ ] The check runs once a day while the API is up
- [ ] A clean run records zero mismatches
- [ ] A balance changed by hand shows up as a mismatch in the next run
- [ ] A failed run is logged and does not stop the API

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/warehouse.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** None

**Files likely touched:**
- `backend/src/jobs/stockCheck.ts` (new)
- `backend/src/index.ts`
- `backend/src/modules/inventory/service.ts`
- `backend/tests/warehouse.test.ts`

**Estimated scope:** Small: 2-4 files

## Task 7: Record the pilot decisions and bring the status docs up to date

**Description:** Get answers to the decisions in plan.md that block Release 1, and record them there with dates. Rewrite PROJECT_STATUS.md to match the code. It currently lists hold, split payment, transfers, and goods receipt as missing, and they work. Add the one checkpoint test the 15 Dec plan left out.

**Acceptance criteria:**
- [ ] Every decision that blocks Release 1 has an answer and a date in plan.md
- [ ] A test shows a saved bill changes profit and the trial balance still balances
- [ ] PROJECT_STATUS.md describes what works today, with no contradictions, and points to plan.md for what comes next
- [ ] The README "What is built" section matches PROJECT_STATUS.md

**Verification:**
- [ ] Tests pass: `npm test`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Tasks 1 to 6, so the status describes the fixed app

**Files likely touched:**
- `tasks/plan.md`
- `PROJECT_STATUS.md`
- `README.md`
- `backend/tests/desk.test.ts`

**Estimated scope:** Small: 4 files

---

# Release 1: Bhopal pilot counter

## Task 8: Open and close a shift with a cash count, paid-in, and paid-out — done

**Description:** A shift today is a desk record that is open or closed. Add paid-in and paid-out entries with a reason during the shift. At close, the cashier enters the counted cash. The app works out expected cash as opening cash + cash sales − cash refunds + cash due collections + paid-in − paid-out, for that cashier between open and close. A difference above the agreed amount needs a manager's note.

**Acceptance criteria:**
- [ ] 500 opening cash + 800 cash sales − 100 cash refund gives 1,200 expected
- [ ] A 300 UPI payment is listed but does not change expected cash
- [ ] A paid-out of 50 with a reason lowers expected cash by 50
- [ ] A difference above the agreed amount cannot close without a manager's note
- [ ] A closed shift cannot be closed again, and a cashier cannot open a second shift while one is open
- [ ] The close summary lists cash, UPI, card, refunds, paid-in, paid-out, expected, counted, and the difference

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/desk.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** The cash difference decision in plan.md

**Files likely touched:**
- `backend/src/modules/desk/service.ts`
- `backend/src/modules/desk/routes.ts`
- `frontend/src/features/desk/DeskPages.tsx`
- `backend/tests/desk.test.ts`

**Estimated scope:** Medium: 4 files

## Task 9: A cashier signs in on the counter with a PIN — done

**Description:** The API already accepts a PIN for a register (`POST /api/v1/auth/pin`). Add a PIN screen. The counter remembers its device id, so a cashier types only the PIN.

**Acceptance criteria:**
- [ ] A manager sets a counter once to a register device id, such as `bpl-counter-1`
- [ ] The Bhopal cashier signs in on that counter with PIN `1234`
- [ ] A wrong PIN, or a PIN for a user who cannot use that branch, shows the server's message
- [ ] Email and password sign-in still works

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/auth.login.test.ts`
- [ ] Build succeeds: `npm run typecheck`
- [ ] Manual check: sign in with the seeded PIN on `bpl-counter-1`

**Dependencies:** None

**Files likely touched:**
- `frontend/src/features/auth/LoginPage.tsx`
- `frontend/src/lib/api.ts`

**Estimated scope:** Small: 2 files

## Task 10: A manager approves a bigger discount at the counter

**Description:** A discount above the cashier's limit is refused today. Instead, ask for a manager's PIN and a reason at the counter. The bill saves only when that manager's own limit covers the discount. The audit row names the approver and the reason.

**Acceptance criteria:**
- [ ] A discount above the cashier's limit asks for a manager PIN and a reason
- [ ] A PIN from a manager whose limit covers the discount lets the bill save
- [ ] A wrong PIN, or a manager whose limit is too low, is refused
- [ ] A manager cannot approve a discount on their own bill
- [ ] The invoice's audit row records the approver and the reason

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/catalog.pos.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Task 9, which adds the PIN entry the approval reuses. The discount decision in plan.md

**Files likely touched:**
- `backend/src/modules/pos/billing.ts`
- `backend/src/modules/pos/billRoutes.ts`
- `backend/src/modules/users/authService.ts`
- `frontend/src/features/pos/PosPage.tsx`
- `backend/tests/catalog.pos.test.ts`

**Estimated scope:** Medium: 5 files

## Task 11: Counter safety: scanning never pays, carts survive a refresh, and reprints never rebill

**Description:** A keyboard scanner types the code and presses Enter. That Enter must only add an item, never complete the payment. A cart must survive a page refresh and must never move to another branch on its own. A failed print must offer a reprint of the same bill, not a new one.

**Acceptance criteria:**
- [ ] Enter in the scan box adds an item. Completing payment needs its own key or button
- [ ] While the cashier types in the customer, quantity, discount, or payment fields, scans do not go into those fields
- [ ] After a refresh, the cart, customer, and discounts come back for the same branch and counter
- [ ] Changing branch with items in the cart asks first. A Bhopal cart is never shown under Indore
- [ ] Reprint shows the saved bill, marked "Copy", and creates no new bill, payment, or stock movement

**Verification:**
- [ ] Build succeeds: `npm run typecheck`
- [ ] Manual check: scan 20 mixed labels quickly with a USB scanner and compare the count with a paper list. Refresh with a full cart. Cancel a print and reprint

**Dependencies:** None

**Files likely touched:**
- `frontend/src/features/pos/PosPage.tsx`
- `frontend/src/app/Layout.tsx`
- `frontend/src/features/ops/WorkPages.tsx`

**Estimated scope:** Medium: 3 files

## Task 12: Exchange: take one item back and sell another in one step

**Description:** Today a return and a new bill are two separate actions. An exchange runs both in one transaction, so the customer pays, or gets back, only the difference. If the new bill fails, the return does not save either.

**Acceptance criteria:**
- [ ] A 500 return against a 650 replacement asks for 150, with nothing else to adjust
- [ ] One exchange writes one credit note and one invoice, linked to the original bill
- [ ] Stock comes back for the returned item and goes out for the new one
- [ ] If the new item is out of stock, nothing saves
- [ ] Repeating the request with the same Idempotency-Key does not exchange twice

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/operations.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** The return policy decision in plan.md

**Files likely touched:**
- `backend/src/modules/operations/service.ts`
- `backend/src/modules/operations/routes.ts`
- `backend/src/modules/pos/billing.ts`
- `frontend/src/features/ops/WorkPages.tsx`
- `backend/tests/operations.test.ts`

**Estimated scope:** Large: 5 files, two flows joined in one transaction

## Task 13: The receipt and the A4 tax invoice print correctly on the shop's printers

**Description:** Printing uses the browser's print with the print styles in `frontend/src/index.css`. Set an 80 mm receipt layout and an A4 tax invoice layout, and test both on the pilot counter's printers. A print request is not proof of paper, so the bill stays on screen after printing.

**Acceptance criteria:**
- [ ] The receipt fits 80 mm paper with no cut-off text, and shows the bill number, lines, tax, payments, change, and a QR of the bill number
- [ ] The A4 invoice shows the branch GSTIN, invoice number and date, place of supply, HSN, taxable value, CGST and SGST or IGST, total in words, and the customer's GSTIN when given
- [ ] A cancelled print or a paper jam leaves the saved bill on screen with Reprint

**Verification:**
- [ ] Build succeeds: `npm run typecheck`
- [ ] Manual check: print one cash bill and one B2B bill on the pilot counter's printers

**Dependencies:** Task 11 (reprint). The printer decision in plan.md

**Files likely touched:**
- `frontend/src/index.css`
- `frontend/src/features/pos/PosPage.tsx`
- `frontend/src/features/ops/WorkPages.tsx`

**Estimated scope:** Medium: 3 files plus testing on hardware

## Task 14: Set up and test a scanner without changing stock

**Description:** A USB scanner in keyboard mode needs no driver code, but each one must be set up the same way (keyboard mode, matching keyboard layout, one Enter at the end) and tested. Add a test-scan box that shows what each scan resolved to, and save one device record per counter, using the existing `printer` record type in the desk.

**Acceptance criteria:**
- [ ] The test box shows the raw text, the matched SKU and variant, and a running count, using the read-only resolve call
- [ ] Testing never adds to a cart or changes stock
- [ ] A DSM QR, a plain barcode with leading zeros, and a serial label all resolve correctly
- [ ] A device record saves the counter, model, connection mode, tester, and test date
- [ ] The POS shows when the counter's scanner was last tested, with a link to the test box

**Verification:**
- [ ] Build succeeds: `npm run typecheck`
- [ ] Manual check: run five scans on the pilot scanner and compare the count

**Dependencies:** The scanner decision in plan.md

**Files likely touched:**
- `frontend/src/features/desk/DeskPages.tsx`
- `frontend/src/features/pos/PosPage.tsx`
- `backend/src/modules/desk/service.ts`

**Estimated scope:** Small: 3 files

## Task 15: Pass the counter checks T01–T06

**Description:** The pilot release gate from the V2 plan (page 22). Automate the server half as tests. Run the full checks at a test register with the real devices, and record each result in `tasks/pilot-checks.md`.

**Acceptance criteria:**
- [ ] T01: two scans of the 549 ESP32 38-pin give 1,098. 1,100 cash received gives 2 change. One bill, two units out of stock, one journal
- [ ] T02: the 449 30-pin and 549 38-pin boards make two lines and 998. The same serial scanned twice is refused the second time
- [ ] T03: 20 quick mixed scans match a paper list, and no scan triggers payment or lands in another field
- [ ] T04: on a 1,098 bill, 500 cash and 598 UPI. The drawer's expected cash rises by 500 only
- [ ] T05: a cancelled print and an out-of-paper fault both end in a reprint of the same bill, with no second bill, payment, or stock movement
- [ ] T06: a browser restart with a full cart, a scanner that slept, and two counters selling the last unit. Stock, movements, and counted cash reconcile at close

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/catalog.pos.test.ts`
- [ ] Each check recorded in `tasks/pilot-checks.md` with tester, device, browser, date, and result

**Dependencies:** Tasks 8 to 14. The daily close sign-off decision in plan.md

**Files likely touched:**
- `backend/tests/catalog.pos.test.ts`
- `tasks/pilot-checks.md` (new)

**Estimated scope:** Medium: tests plus a day at the counter

---

# Release 2: Month-end and GST

## Task 16: GSTR-1 figures for one GSTIN and one month

**Description:** One screen and one download that give the accountant what GSTR-1 needs for a GSTIN and a month: B2B invoices by customer GSTIN, B2C totals by state and rate, the HSN summary, credit notes linked to their invoices, and the invoice number ranges used. Bhopal and Indore come out together because they share a GSTIN.

**Acceptance criteria:**
- [ ] Totals equal that month's invoices for that GSTIN, minus its credit notes
- [ ] An invoice and its partial credit note appear as separate, linked records
- [ ] Bhopal and Indore bills appear together. Nagpur bills appear only under Nagpur's GSTIN
- [ ] Cancelled invoices appear in the number ranges but not in the totals
- [ ] The download is in the format the CA asked for

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/gst.test.ts` (new)
- [ ] Build succeeds: `npm run typecheck`
- [ ] Manual check: the CA compares the first pilot month with their own working

**Dependencies:** Task 4. The GST format decision in plan.md

**Files likely touched:**
- `backend/src/modules/reports/service.ts`
- `backend/src/modules/reports/routes.ts`
- `frontend/src/features/desk/DeskPages.tsx`
- `backend/tests/gst.test.ts` (new)

**Estimated scope:** Large: 4 files, and the format must be right

## Task 17: GSTR-3B summary for one GSTIN and one month

**Description:** The tax collected on sales minus the tax paid on purchases, for one GSTIN and one month. Sales tax comes from invoices and credit notes. Purchase tax comes from goods receipts and supplier returns.

**Acceptance criteria:**
- [ ] Output CGST, SGST, and IGST match Task 16 for the same month
- [ ] Input tax matches that month's goods receipts minus supplier returns
- [ ] The net amount payable is shown for each tax

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/gst.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Task 16

**Files likely touched:**
- `backend/src/modules/reports/service.ts`
- `frontend/src/features/desk/DeskPages.tsx`
- `backend/tests/gst.test.ts`

**Estimated scope:** Medium: 3 files

## Task 18: Record supplier bills, pay suppliers, and see what is owed to each one

**Description:** A goods receipt credits the supplier today, but there is no supplier bill and nothing records paying them. Add the supplier's bill against a receipt, a payment by cash or bank, and a statement per supplier with receipts, returns, bills, and payments.

**Acceptance criteria:**
- [ ] A supplier bill links to its receipt, and a difference between bill and receipt is shown before payment
- [ ] A payment reduces what is owed and posts a balanced journal (debit Suppliers, credit cash or bank)
- [ ] A payment above what is owed is refused
- [ ] The supplier statement shows a running balance
- [ ] Only roles that can create goods receipts can record bills and payments

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/operations.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** None

**Files likely touched:**
- `backend/src/modules/operations/service.ts`
- `backend/src/modules/operations/model.ts`
- `backend/src/modules/operations/routes.ts`
- `frontend/src/features/desk/DeskPages.tsx`
- `backend/tests/operations.test.ts`

**Estimated scope:** Medium: 5 files

## Task 19: One customer payment clears several dues, oldest first

**Description:** `collectDue` in `backend/src/modules/operations/service.ts` takes a payment against one invoice. A customer often pays one amount against several bills. Apply a payment to the customer's open dues, oldest first, and show which bills it cleared.

**Acceptance criteria:**
- [ ] 1,000 against dues of 600 and 500 clears the first and leaves 100 on the second
- [ ] Sending the same payment again with the same Idempotency-Key changes nothing
- [ ] The journal balances, and the receipt lists each invoice it touched
- [ ] A payment above all open dues is refused, or saved as an advance if the owner decides so

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/operations.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** None

**Files likely touched:**
- `backend/src/modules/operations/service.ts`
- `backend/src/modules/operations/routes.ts`
- `frontend/src/features/customers/CustomersPage.tsx`
- `backend/tests/operations.test.ts`

**Estimated scope:** Medium: 4 files

## Task 20: Cash book, bank book, and day book for a date range, with CSV export

**Description:** The books screen shows totals per account today. Add one account's movements with a running balance (cash book for each branch, bank book), and a day book with every journal of a day. Every line links to its document. All of them export as CSV.

**Acceptance criteria:**
- [ ] The cash book's opening balance equals all movements before the from date
- [ ] Every line shows date, document number, debit, credit, and running balance, and opens its document
- [ ] The day book lists every journal on that day, and each one balances
- [ ] The CSV matches the screen, with the branch, period, and time of export in its header

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/desk.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Task 4

**Files likely touched:**
- `backend/src/modules/desk/service.ts`
- `backend/src/modules/desk/routes.ts`
- `frontend/src/features/desk/DeskPages.tsx`
- `backend/tests/desk.test.ts`

**Estimated scope:** Medium: 4 files

## Task 21: A transfer to a branch with a different GSTIN issues a tax invoice

**Description:** Under GST, each GSTIN counts as a separate business. Sending stock from Bhopal (Madhya Pradesh) to Nagpur (Maharashtra) is a taxable supply and needs a tax invoice with IGST. Bhopal to Indore shares a GSTIN and stays a delivery challan, as today. `dispatchTransfer` in `backend/src/modules/operations/service.ts` moves stock only.

**Acceptance criteria:**
- [ ] A transfer between branches with the same GSTIN works as today, with no tax
- [ ] A transfer to a different GSTIN carries IGST at each item's GST rate on the agreed transfer value
- [ ] The sender's GSTR-1 shows it as a B2B supply to the receiving GSTIN. The receiver's GSTR-3B shows the input tax
- [ ] The journal balances, and stock cost stays at the sender's average cost

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/operations.test.ts`
- [ ] Build succeeds: `npm run typecheck`
- [ ] Manual check: the CA reviews one Bhopal-to-Nagpur transfer

**Dependencies:** Tasks 16 and 17. The transfer value decision in plan.md

**Files likely touched:**
- `backend/src/modules/operations/service.ts`
- `backend/src/modules/operations/model.ts`
- `backend/src/modules/accounting/service.ts`
- `backend/src/modules/reports/service.ts`
- `frontend/src/features/ops/WorkPages.tsx`
- `backend/tests/operations.test.ts`

**Estimated scope:** Large: 6 files, tax rules involved

---

# Release 3: Stock and receiving

## Task 22: Receive a purchase order in parts, with good, damaged, and missing counts

**Description:** A purchase order is received once and in full today (`receiveOrder` in `backend/src/modules/desk/service.ts`). Allow several receipts against one order. Each receipt counts good, damaged, and rejected units. What has not arrived stays open on the order until it arrives or is closed with a reason.

**Acceptance criteria:**
- [ ] Order 10 and receive 8 good and 1 damaged: 8 become sellable, 1 goes to Damaged, and 1 stays open on the order
- [ ] A second receipt for the open unit closes the line
- [ ] Receiving more than was ordered is refused
- [ ] The supplier is owed only for accepted units, at the receipt's cost
- [ ] Closing an order with open lines needs a reason

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/operations.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Task 18, so bills match accepted units

**Files likely touched:**
- `backend/src/modules/desk/service.ts`
- `backend/src/modules/operations/service.ts`
- `frontend/src/features/desk/DeskPages.tsx`
- `backend/tests/operations.test.ts`

**Estimated scope:** Large: 4 files, changes an existing flow

## Task 23: Receive a transfer with damaged or missing units

**Description:** `receiveTransfer` accepts the whole transfer as sent. Let the receiving branch count good, damaged, and missing units. Missing units stay on a discrepancy list until a manager resolves them.

**Acceptance criteria:**
- [ ] Ship 10, receive 8 good and 2 damaged: the destination gains 8 sellable and 2 damaged, and transit clears
- [ ] Company stock is the same before and after
- [ ] Missing units stay visible on a discrepancy list with the transfer number until a manager resolves them
- [ ] Both branch managers can see the discrepancy

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/operations.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** None

**Files likely touched:**
- `backend/src/modules/operations/service.ts`
- `backend/src/modules/operations/model.ts`
- `backend/src/modules/operations/routes.ts`
- `frontend/src/features/ops/WorkPages.tsx`
- `backend/tests/operations.test.ts`

**Estimated scope:** Medium: 5 files

## Task 24: A stock count waits for a manager's approval, with an optional blind count

**Description:** `stockTake` in `backend/src/modules/operations/fulfillment.ts` adjusts stock as soon as a count is saved. Save the count as pending instead. The counter can hide the expected quantity (blind count). A manager reviews the differences and approves. Only then do the adjustments post.

**Acceptance criteria:**
- [ ] Saving a count does not change stock
- [ ] In a blind count, the person counting never sees the expected quantity
- [ ] The manager sees each difference in units and value, and can ask for a recount
- [ ] Approving posts the adjustments once. A second approval is refused
- [ ] A difference above the approver's adjustment limit needs the adjustment-approve permission

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/warehouse.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** None

**Files likely touched:**
- `backend/src/modules/operations/fulfillment.ts`
- `backend/src/modules/operations/model.ts`
- `backend/src/modules/operations/routes.ts`
- `frontend/src/features/ops/WarehousePage.tsx`
- `backend/tests/warehouse.test.ts`

**Estimated scope:** Medium: 5 files

## Task 25: Reorder suggestions with lead time, safety stock, stock on the way, and pack size

**Description:** The reorder list today flags items at or below their minimum. Use the V2 plan's formula: suggested = max(0, daily sales × lead time + safety stock − free stock − stock already ordered or in transit), rounded up to the supplier's pack size. Show the working, and let a buyer edit the quantity with a reason before starting a purchase order.

**Acceptance criteria:**
- [ ] 5 a day for 7 days, plus 15 safety, less 10 free and 12 on the way, gives 28. A pack of 10 suggests 30
- [ ] An item with no sales in 30 days is not suggested
- [ ] A purchase order started from the list counts as "on the way" in the next run
- [ ] Each suggestion shows its inputs, and an edited quantity keeps the buyer's reason

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/warehouse.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Task 3 (the purchase order link). The lead time and pack size decision in plan.md

**Files likely touched:**
- `backend/src/modules/operations/service.ts`
- `backend/src/modules/products/model.ts`
- `frontend/src/features/ops/WorkPages.tsx`
- `backend/tests/warehouse.test.ts`

**Estimated scope:** Medium: 4 files

## Task 26: Write off damaged stock

**Description:** Stock can be marked damaged and sent back to the supplier, but there is no write-off when it cannot be returned. Add a write-off that removes damaged units and books the loss at average cost.

**Acceptance criteria:**
- [ ] A write-off lowers the damaged count and the stock value
- [ ] The journal debits stock adjustment and credits inventory, at average cost
- [ ] A write-off above the user's adjustment limit is refused
- [ ] Writing off more than is damaged is refused

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/operations.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** None

**Files likely touched:**
- `backend/src/modules/operations/service.ts`
- `backend/src/modules/operations/routes.ts`
- `frontend/src/features/stock/StockPage.tsx`
- `backend/tests/operations.test.ts`

**Estimated scope:** Small: 4 files

## Task 27: A branch requests a transfer, and the warehouse approves and sends it

**Description:** A transfer is sent directly today. Add a request step: a branch asks for items, someone with transfer approval approves, and approving sends the transfer through the existing dispatch.

**Acceptance criteria:**
- [ ] A branch can request items from another location
- [ ] Only a user with the transfer-approve permission can approve, and not on their own request
- [ ] Approving dispatches through `dispatchTransfer`, so stock goes in transit as today
- [ ] A rejected request moves no stock and shows the reason

**Verification:**
- [ ] Tests pass: `npm run test -w backend -- tests/operations.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Task 21, so an approved transfer to Nagpur gets its tax invoice

**Files likely touched:**
- `backend/src/modules/operations/service.ts`
- `backend/src/modules/operations/model.ts`
- `backend/src/modules/operations/routes.ts`
- `frontend/src/features/ops/WorkPages.tsx`
- `backend/tests/operations.test.ts`

**Estimated scope:** Medium: 5 files

---

## Later

No task details yet. Each item in plan.md's "Later" list gets written up here when it is approved.
