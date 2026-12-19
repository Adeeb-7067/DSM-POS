# DSM-POS permissions

Permissions are enforced on the server by `requirePermission` and per-record checks. Branch scope is enforced by `assertBranch`. The menu (`frontend/src/lib/deskNav.ts`) is aligned with the server (fixed 18 Dec). A page reached by URL without permission shows "No access".

Defaults live in `backend/src/modules/users/defaultRoles.ts`. Owner and Company Admin have every permission.

| Key permission | Branch Mgr | Warehouse Mgr | Inventory Mgr | Purchase Mgr | Sales Mgr | Sales Exec | Cashier | Accountant | HR Mgr |
|---|---|---|---|---|---|---|---|---|---|
| pos.bill.create / pos.return.create | Y/Y | – | – | – | – | – | Y/Y | – | – |
| sales.invoice.create / cancel | Y/Y | – | – | – | Y/Y | Y/– | – | – | – |
| pos.shift.manage | Y | – | – | – | – | – | – | – | – |
| inventory.adjustment.create | Y | Y | Y | – | – | – | – | – | – |
| purchasing.order.create / grn.create | –/Y | Y/Y | – | Y/Y | – | – | – | – | – |
| accounting.journal.view / manage | Y/– | – | – | – | – | – | – | Y/Y | – |
| report.report.export | – | – | – | – | – | – | – | Y | – |
| audit.log.view | Y | – | – | – | – | – | – | Y | – |
| user.user.manage | – | – | – | – | – | – | – | – | Y |
| product.cost.view | Y | – | Y | Y | Y | – | – | Y | – |

Role limits:

| Role | Discount | Refund | Adjustment value |
|---|---|---|---|
| Branch Manager | 20% | ₹20,000 | ₹10,000 |
| Sales Manager | 15% | ₹10,000 | – |
| Warehouse Manager | – | – | ₹2,000 |
| Sales Executive | 5% | – | – |
| Cashier | 5% | ₹500 | – |

## Defined but never enforced

`inventory.adjustment.approve`, `purchasing.order.approve`, `accounting.period.manage`, `approval.request.approve`, `transfer.transfer.approve`, `identifier.label.print`, `pricing.priceList.view` / `manage`, `inventory.oversell.override`, `sales.discount.override`.

These should be wired up as their workflows are built (the approval queue in roadmap phase 3), or removed.

## Gaps

- **No role editor.** Roles can only change through `PATCH /roles/:id`.
- **Only Owner and Admin can create products.** The Product Manager role lacks `product.manage`.
- **Desk record kinds without their own rule** fall back to `organization.branch.manage`. For example, only Owner and Admin can read payroll.
- **The backup endpoint ignores per-kind permissions.**

## Verified by test or live check

- Cashier gets 403 on users, backup, export, audit, journals, branch delete and product create.
- Store keeper gets 403 on POS and invoice cancel.
- Cashier gets 403 on another branch's location.
- Accountant gets 403 on user create.
- The menu hides pages each role cannot use (browser check, 18 Dec).
