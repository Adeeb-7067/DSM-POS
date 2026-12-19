# DSM-POS business workflows (as built)

Traced in code on 19 Dec 2026. Paths are under `backend/src`. "Writes" lists every dependent record created in the same transaction.

## Sale (POS bill)

Route: `POST /pos/bills` → `pos/billing.ts completeBill`.

1. **Customer:** found or created by phone (an existing customer's name is not updated).
2. **Pricing:** price, tax and place of supply are computed on the server. Below-cost sales are checked against the weighted average cost.
3. **Discounts:** promo code, then the discount limit. Above the cashier's limit, a manager PIN and reason are needed. Self-approval is blocked and PIN guesses are rate-limited.
4. **Payment rules:**
   - Overpayment is rejected.
   - Part-payment needs a phone number.
   - Credit-limit check (see the gaps below).
5. **Writes:**
   - Gapless invoice number.
   - Serial unit marked sold.
   - Stock ledger row and balance decrement, guarded atomically.
   - Invoice.
   - Balanced journal: payments or receivable, COGS, sales, GST, inventory, round-off.
   - Audit row with the approver.
   - Idempotency record in the same transaction.

**Gaps:**
- Credit limits cannot be set, so pay-later is unlimited for `sales.invoice.create`.
- Shipping is not taxed.
- Discounts are not visible in the books.
- No link to the register or shift.
- No outbox event.

## Collect a due

Route: `POST /ops/invoices/:id/collect` (cash, UPI, card, wallet).

**Writes:**
- Guarded balance decrement on the invoice.
- Wallet decrement, if paid from the wallet.
- Payment line with `paidAt` and `collectedBy`.
- Journal: debit the payment account, credit receivable.

**Gaps:**
- No audit row.
- No receipt number.
- No way to allocate one payment across several invoices.

## Return, credit note and exchange

Route: `POST /ops/returns`. With an exchange: `POST /ops/exchanges`, which has an idempotency key.

**Writes:**
- `returnedQty` on the invoice lines.
- Credit note `CN-…`.
- Stock back into on-hand at the original cost.
- The credit is applied to any due first, then refunded by the original method (or cash if the bill had mixed methods).
- Journal reversing sales and GST.

**Fixed 19 Dec:**
- A return that clears the due marks the bill `paid`.
- An exchange on a part-paid bill now clears the due first and credits only the remainder. Before, its journal could not balance.

**Gaps:**
- The refund limit has no manager override.
- No audit row on returns.

## Invoice cancel

Route: `POST /desk/invoices/:id/cancel`. Blocked once anything has been returned.

**Writes:**
- Atomic claim of the invoice.
- Serials released.
- Stock restored.
- Mirror journal of the original bill.
- **Since 19 Dec:** each later due collection is reversed (refunded by the same method, and wallet money is credited back to the customer).
- An audit row with the reason and the before and after amounts.

**Gap:** a cancel is allowed at any age. GST practice after filing is to issue a credit note instead. This needs a policy decision.

## Quote to invoice

Quotes are desk records. Conversion claims the quote once and calls `completeBill` with no payments, so the result is a credit bill. Prices are re-resolved at conversion, and the quote's discount and coupon are ignored.

## Purchasing

1. **Purchase order:** a desk record.
2. **Receive:** `receiveOrder` claims the PO, then calls `receiveGoods`. These are two steps, and a crash between them leaves `refId:'pending'`.
3. **Goods receipt (`receiveGoods`) writes:**
   - GRN number.
   - Stock ledger `purchase` and a new weighted average cost.
   - Last purchase cost.
   - Serial units.
   - Journal: debit inventory and input GST, credit suppliers.
   - Audit row.
4. **Supplier return:** checks the quantity against that supplier's GRNs, then writes stock out and a journal debiting suppliers.

**Gaps:**
- **No supplier payment anywhere.**
- No supplier ledger or statement.
- No partial receipt.
- No three-way match.

## Transfer

- **Dispatch:** stock moves out of the source to in-transit at the destination.
- **Receive:** in-transit moves to on-hand.

**Gaps:** single line only, no partial or short receipt, no cancel, no audit rows.

## Warehouse order

- **Create:** stock is reserved.
- **Packed, shipped or picked up:** stock is issued.
- **Cancel:** the reservation is released.

**Gap:** stock leaves with **no invoice and no COGS journal**.

## Stock adjustment, damage and count

- **Adjustment and damage:** a role value limit applies. The stock ledger and an ADJUST-versus-inventory journal are written, plus an audit row.
- **Stock take:** one transaction per line, so a count is not atomic.
- **Nightly check:** compares balances with the ledger and writes an audit row. There is no alert.

## Register (shift)

1. **Open:** a desk record with the opening cash. One open shift per user.
2. **Pay in or out:** appended to the shift, with **no journal and no audit row**.
3. **Expected cash:**
   - Opening cash
   - plus cash sales
   - minus cash refunds
   - plus cash collections
   - plus cash wallet top-ups
   - plus pay-ins
   - minus pay-outs
   
   Cancelled bills have been excluded since 19 Dec.
4. **Close:** a counted amount. A manager PIN is needed above a ₹500 difference.

**Gaps:**
- Cash expenses are not subtracted.
- No over/short journal.
- Invoices carry no shift id.

## Expense, income and wallet top-up

Desk records that post journals:
- **Expense:** debit expense, credit cash.
- **Income:** debit cash, credit other income.
- **Wallet:** debit the payment method, credit wallet.

Amounts cannot be edited after saving.

**Gap:** transfer, bank account, salary and payroll records post nothing.

## Not built

- Supplier payments.
- Customer and supplier statements.
- Period locking.
- Equity and opening balances.
- Leave and payroll calculation.
- Repairs and warranty.
- Approval queue wired to actions.
- Outbox events and handlers.
- Messaging or payment gateways.
