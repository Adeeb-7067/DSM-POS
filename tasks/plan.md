# Implementation Plan: Remaining shop features

Source spec: PROJECT_STATUS.md, checked against the code on 15 Dec 2026. Website integration is out of this plan.

## Overview

The counter, stock ledger, GST, and journals already work. What is left is the features a shop still cannot finish: selling a serial unit, editing prices, statements an accountant can sign, documents with more than one line, a simple people desk, and two later integrations that need outside systems. Each task is one vertical slice. The next task starts only after the current one has a passing test.

## Architecture Decisions

- Keep money in integer paise and stock changes inside the existing ledger. A serial unit is one row plus one label. It does not get its own stock bucket.
- Quotes and purchase orders stay on the records the desk already saves. The next step is more than one line on the same record, not a second document system.
- People records do not calculate PF, ESI, or TDS. The written spec leaves statutory payroll out.
- E-invoice and offline billing wait until the documents they attach to are real. E-invoice needs a government portal login this repo does not have. Offline billing needs a local queue and a reconnect rule.
- Website sync stays deferred, as requested.

## Task List

### Phase 1: Serial units
- [x] Task 1: Receive a serial item, print one label per unit, sell that label once

### Checkpoint: Serial units
- [x] A goods receipt of a serial SKU increases stock by the quantity and creates that many labels
- [x] Scanning the product SKU is still refused
- [x] Scanning a unit label sells it once. A second sale of the same label is refused
- [x] Server tests for this slice pass

### Phase 2: Prices and statements
- [x] Task 2: Edit a selling price on a price list from a screen
- [x] Task 3: Show a trial balance that balances, plus profit and loss and a balance sheet, from the journals already posted

### Checkpoint: Books
- [ ] A saved bill changes profit and the trial balance still matches
- [ ] Typecheck and the server suite pass

### Phase 3: Real documents
- [x] Task 4: A quote can hold more than one item, then convert once into a bill
- [x] Task 5: A purchase order can hold more than one item, then receive once into stock

### Checkpoint: Documents
- [ ] Converting the same quote twice does not create two bills
- [ ] Receiving the same order twice does not add stock twice

### Phase 4: People desk
- [x] Task 6: Record an employee and one attendance day, without statutory payroll

### Checkpoint: People
- [ ] A second open attendance for the same person on the same day is refused

### Phase 5: Later, not in the current build
- [x] Task 7: Offline bills queue on the browser and post when the API is back
- [x] Task 8: E-invoice payload for a tax invoice, submitted only when portal credentials exist
- Website connection: deferred

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Serial stock and unit rows disagree | High | Create the unit rows in the same transaction as the goods receipt. Mark the unit sold in the same transaction as the bill. |
| E-invoice built against a guessed government API | High | Do not invent IRN calls. Stop at a payload until credentials exist. |
| Offline queue double-posts a bill | High | Reuse the Idempotency-Key the counter already sends. |

## Open Questions

- None for Task 1. Later tasks stay in this order unless you change it.
