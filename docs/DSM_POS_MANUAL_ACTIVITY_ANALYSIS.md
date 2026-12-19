# DSM-POS manual activity analysis

The counts below come from reading the screens' code and from the 18–19 Dec browser QA. Times are estimates to be replaced by the pilot baseline: see the pilot measures in `tasks/plan.md`.

| Workflow | Today | Manual work that remains | Proposed change | Removes |
|---|---|---|---|---|
| Simple cash sale | Scan, then F12. Price, tax, stock, journal and number are automatic. About 3 actions for one item | Typing a phone number when the customer is known | Customer lookup by name. Remember the last customer on the counter | 1 field |
| Pay-later sale | Phone and part payment | A manager is checked on discount only, not on credit | Credit limit per customer (N2) | Owner phone calls approving credit |
| Collect a due | Open invoice, then Collect | One invoice at a time | Multi-invoice payment, oldest first (Task 19) | Re-entering the same payment several times |
| Return | Open invoice, quantity, reason, save | Picking the refund method is impossible; the cashier refunds the original method by hand when payments were mixed | A refund-method choice | Hand-reconciling the till |
| Goods receipt | One item per receipt | Repeating supplier, location and form for every line | Multi-line receipt from a purchase order, partial receipt (N8, Task 22) | Repeated fields for every line on the supplier bill |
| Purchase order | Prefilled from the reorder list | Unit cost is entered per line (the prefill is 0) | Prefill the last purchase cost and preferred supplier | One field per line |
| Transfer | One line per transfer | Repeating for each item | Multi-line transfer (N8) | As above |
| Stock count | Counted quantity per line | Each line commits separately | Count session with approval (Task 24) | Partial counts left behind |
| Register close | Count, close, manager PIN if the difference is over ₹500 | Expenses paid from the till are not in expected cash, so the cashier explains the gap by hand | Subtract cash expenses. Over/short journal (N3) | A daily reconciliation note |
| Daily owner report | The owner opens the dashboard and reports | Asking staff for dues, cash and stock problems | Daily summary at day close (N23). Tasks from exceptions (N21) | Phone calls and spreadsheets |
| Overdue dues | The Dues list in Reports | Someone must check it and call | Reminder task and WhatsApp/SMS once providers exist (N20) | A daily manual check |
| GST filing | Reports, GST by rate | The accountant rebuilds GSTR tables in Excel | GSTR-1 and 3B exports (Tasks 16–17) | Monthly spreadsheet work |
| Payroll | Free-text records | Everything is done by hand | Attendance linked to users and a payroll calculation (N17, needs D5) | The monthly salary sheet |

**Ground rule for every change:** the employee does the primary action once, and dependent records are written in the same transaction (already true for sale, return, receipt, transfer and cancel).
