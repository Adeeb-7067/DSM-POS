# Remaining features

Website connection is not on this list.

## Task 1: Receive a serial item, print one label per unit, sell that label once

**Description:** A goods receipt of a serial-tracked product creates one in-stock unit and one scan code per quantity. The product SKU still cannot be sold. Scanning a unit code sells that unit once, deducts one from stock, and refuses a second sale.

**Acceptance criteria:**
- [x] Receiving one serial unit adds one to on-hand stock and returns one code
- [x] Resolving the product SKU returns the serial-required error
- [x] Resolving a unit code at its location succeeds, and the bill for that code saves
- [x] A second bill for the same code is refused and stock stays correct

**Verification:**
- [x] Tests pass: `npm run test -w server -- tests/catalog.pos.test.ts`
- [x] Build succeeds: `npm run typecheck`
- [ ] Manual check: receive a multimeter, scan the new code at POS, complete the bill

**Dependencies:** None

**Files likely touched:**
- `server/src/modules/identifiers/model.ts`
- `server/src/modules/identifiers/service.ts`
- `server/src/modules/operations/service.ts`
- `server/src/modules/pos/billing.ts`
- `server/src/modules/pos/billRoutes.ts`
- `client/src/features/pos/PosPage.tsx`
- `client/src/features/ops/WorkPages.tsx`
- `server/tests/catalog.pos.test.ts`

**Estimated scope:** Medium: 3-5 files

## Task 2: Edit a selling price on a price list from a screen

**Description:** The owner can change the POS selling price of one SKU. The next quote and bill use that price, and the price cannot go above MRP.

**Acceptance criteria:**
- [ ] A price change is stored on the retail POS list
- [ ] The next bill uses the new price
- [ ] A price above MRP is rejected

**Verification:**
- [ ] Tests pass: `npm run test -w server -- tests/catalog.pos.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** None

**Files likely touched:**
- `server/src/modules/pricing/service.ts`
- `client/src/features/products/ProductsPage.tsx`
- `server/tests/catalog.pos.test.ts`

**Estimated scope:** Medium

## Task 3: Statements from posted journals

**Description:** The books screen shows a trial balance that balances, profit and loss, and a balance sheet, using the journals a bill already posts.

**Acceptance criteria:**
- [ ] After one paid bill, trial debit equals trial credit
- [ ] Profit includes that bill's taxable sale minus its cost
- [ ] The screen shows those three figures

**Verification:**
- [ ] Tests pass: `npm run test -w server -- tests/catalog.pos.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** None

**Files likely touched:**
- `server/src/modules/desk/service.ts`
- `client/src/features/desk/DeskPages.tsx`
- `server/tests/desk.test.ts`

**Estimated scope:** Medium

## Task 4: Multi-line quote that converts once

**Description:** A quote can list more than one item. Converting it creates one unpaid bill. Converting it again does not create a second bill.

**Acceptance criteria:**
- [ ] A quote with two lines converts to one bill containing both
- [ ] The second convert is refused

**Verification:**
- [ ] Tests pass: `npm run test -w server -- tests/desk.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Task 1, because a serial line must carry its unit

**Files likely touched:**
- `server/src/modules/desk/service.ts`
- `client/src/features/desk/DeskPages.tsx`
- `server/tests/desk.test.ts`

**Estimated scope:** Medium

## Task 5: Multi-line purchase order received once

**Description:** A purchase order can list more than one item. Receiving it adds each line once. Receiving it again does not.

**Acceptance criteria:**
- [ ] Two lines increase two stock items
- [ ] The second receive is refused

**Verification:**
- [ ] Tests pass: `npm run test -w server -- tests/operations.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Task 1, so a serial line on the order creates unit labels

**Files likely touched:**
- `server/src/modules/desk/service.ts`
- `client/src/features/desk/DeskPages.tsx`
- `server/tests/operations.test.ts`

**Estimated scope:** Medium

## Task 6: Employee and one attendance day

**Description:** An owner can save an employee name and mark that person present for one day. A second mark for the same person and day is refused. No PF, ESI, or TDS.

**Acceptance criteria:**
- [ ] The first attendance row is saved
- [ ] The duplicate day is refused

**Verification:**
- [ ] Tests pass: `npm run test -w server -- tests/desk.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** None

**Files likely touched:**
- `server/src/modules/desk/service.ts`
- `client/src/features/desk/DeskPages.tsx`
- `server/tests/desk.test.ts`

**Estimated scope:** Small

## Task 7: Offline bill queue

**Description:** If the API is unreachable, the counter keeps the bill and posts it with the same Idempotency-Key when the API returns.

**Acceptance criteria:**
- [ ] A failed save stays on the counter
- [ ] A retry with the same key does not create two invoices

**Verification:**
- [ ] Tests pass: `npm run test -w server -- tests/platform.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Tasks 1-3

**Files likely touched:**
- `client/src/features/pos/PosPage.tsx`
- `client/src/lib/api.ts`

**Estimated scope:** Medium

## Task 8: E-invoice payload

**Description:** A tax invoice can be downloaded as the JSON a portal would accept. It is not submitted until portal credentials exist.

**Acceptance criteria:**
- [ ] The payload includes the invoice number, GSTIN, lines, and tax split
- [ ] No network call is made to a government host

**Verification:**
- [ ] Tests pass: `npm run test -w server -- tests/catalog.pos.test.ts`
- [ ] Build succeeds: `npm run typecheck`

**Dependencies:** Task 3

**Files likely touched:**
- `server/src/modules/pos/billRoutes.ts`
- `server/tests/catalog.pos.test.ts`

**Estimated scope:** Small

## Checkpoint: After Tasks 1-3
- [ ] All server tests pass
- [ ] Typecheck passes
- [ ] A serial unit can be received and sold on the running app
