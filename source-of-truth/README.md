# Source of truth

The backend and the frontend both follow this file. If a screen and an API disagree, this file and the code next to it win.

## Money

Amounts are integer paise. ₹1 is 100. There are no floating-point rupees in storage, journals, or stock cost. Parsing and formatting live in `src/money.ts`. The same functions are imported by the API and the shop screens.

## Time

"Today", attendance, and the financial year use `Asia/Kolkata`, exported as `IST_TIMEZONE` from `src/index.ts`. April 1 starts the financial year. Document numbers use that year, not UTC.

## Login

The sign-in body is `loginBodySchema` in `src/index.ts`. The screen and the API validate the same shape.

## Stock

Stock changes only through the inventory ledger in `backend/src/modules/inventory`. A sale, receipt, transfer, return, or adjustment inserts a movement and updates the balance in one transaction. A serial item is one unit row and one label per physical piece. The product SKU is not sold. The unit label is.

## Tax and bills

GST is calculated on the server when a bill is saved. The counter asks the server for the total and collects that amount. Same state is CGST and SGST. Another state is IGST. The invoice total is rounded to the nearest rupee. A repeated Idempotency-Key returns the same bill.

## What this repo is

`backend/` is the API. `frontend/` is the shop. This folder is the contract they share. Website sync is not part of the product yet.
