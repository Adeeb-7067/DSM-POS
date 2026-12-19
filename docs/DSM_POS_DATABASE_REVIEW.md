# DSM-POS database review

MongoDB, accessed through Mongoose. Transactions need a replica set: Atlas has one, and the tests use an in-memory replica set.

## Authoritative sources

| Data | Authoritative source | Copies to keep reconciled |
|---|---|---|
| Stock quantity | `InventoryTransaction` (insert-only ledger) | `InventoryBalance` (checked nightly). **`ItemCost.qty` is never reconciled** |
| Money | `JournalEntry` (insert-only, balanced) | Invoice `amountPaidPaise`, `balancePaise` and `status`. **`Customer.walletPaise`**, which has no wallet ledger |
| Sales | `Invoice` | `lines[].returnedQty` duplicates the sum of the `CreditNote` lines |
| Prices | `PriceHistory` (insert-only), `StockItem` | none |
| Audit | `AuditLog` (insert-only) | none |

## Models and indexes

**Organization:**
- Company, Branch (`code` unique **globally**), StockLocation.

**Users:**
- User: `email`, `phone` and `pinDigest` unique **globally**.
- Role, Session (TTL).

**Catalog:**
- Category, Brand.
- Product: text index, **unused** by search.
- StockItem: `sku` unique globally.
- PriceHistory, PriceList.
- Identifier, SerialUnit: codes unique globally.

**Inventory:**
- InventoryBalance: (item, location) unique.
- InventoryTransaction: insert-only.
- ItemCost.

**Accounting:**
- Account.
- JournalEntry: (source type, source id) unique. **`number` is not unique**, and numbering starts at JV-000002.

**Sales:**
- Invoice: (series, number) unique. **No index on `customerId`, `balancePaise` or `payments.paidAt`**.
- Customer: `phone` unique globally.

**Operations:**
- Supplier.
- GoodsReceipt, StockTransfer, CreditNote: **no unique index on `number`**.
- HeldBill, WarehouseOrder.

**Generic and infrastructure:**
- DeskRecord (`kind` + free `data`).
- Media: image bytes stored in the document, up to 1.5 MB.
- IdempotencyKey: now stores a body hash.
- Counter, Outbox (unused).

## Integrity findings

1. **Generic desk records.** DeskRecord holds 33 kinds, including quotes, purchase orders, payroll, promos and shifts.
   - There is no per-kind schema.
   - `updateRecord` merges any `data` without an audit row.
   - Uniqueness of promo codes, attendance and open shifts is checked by reading first, with no index, so two simultaneous requests can create duplicates.
   - **Plan:** give money-bearing kinds (purchase orders, quotes, shifts, promos) a per-kind Zod schema first, then real models as each module is completed.
2. **Global unique indexes** on phone, email, SKU and branch code. This is fine for a single company. They would have to become `{companyId, field}` before any multi-company use.
3. **Wallet.** `Customer.walletPaise` is changed from three places with no wallet ledger.
   - **Plan:** an insert-only wallet movement record, reconciled against the WALLET account.
4. **Missing indexes** to add:
   - Invoice: `{companyId, customerId}`, `{companyId, balancePaise}`.
   - CreditNote: `{invoiceId}`.
   - DeskRecord: `{companyId, kind, refId}`.
   - GoodsReceipt: `{supplierId}`.
   - HeldBill: `{companyId, userId}`.
   - AuditLog: `{companyId, createdAt}`.
5. **Payment dates.** `payments[].paidAt` is stored as an ISO string and range-queried.
6. **Non-atomic multi-row operations:** stock take and CSV import (one transaction per row).

## Migrations

None are needed for the 19 Dec fixes. The new `bodyHash` field defaults to null, so existing keys are not checked against it.
