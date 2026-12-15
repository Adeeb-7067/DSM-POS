import type { ClientSession } from 'mongoose';
import { AppError } from '../../core/errors';
import type { Actor } from '../../core/types';
import { assertBranch } from '../../core/scope';
import { InventoryBalance, InventoryTransaction, ItemCost, type BalanceDoc } from './model';

export interface StockMovement {
  companyId: string;
  stockItemId: string;
  locationId: string;
  branchId: string;
  qtyChange: number;
  bucket: 'onHand' | 'reserved' | 'inTransit' | 'damaged' | 'quarantine';
  movementType: string;
  unitCostPaise?: number | null;
  refType?: string | null;
  refId?: string | null;
  refNumber?: string | null;
  userId?: string | null;
  reason?: string | null;
}

const ZERO = { onHand: 0, reserved: 0, available: 0, inTransit: 0, damaged: 0, quarantined: 0 };

function bucketField(bucket: StockMovement['bucket']): keyof typeof ZERO {
  if (bucket === 'quarantine') return 'quarantined';
  return bucket;
}

async function currentWac(stockItemId: string, branchId: string, session: ClientSession): Promise<number> {
  const row = await ItemCost.findOne({ stockItemId, branchId }).session(session);
  return row?.wacPaise ?? 0;
}

async function applyWac(movement: StockMovement, session: ClientSession): Promise<number | null> {
  if (movement.bucket !== 'onHand') return movement.unitCostPaise ?? null;
  if (movement.qtyChange > 0 && movement.unitCostPaise != null) {
    const existing = await ItemCost.findOne({ stockItemId: movement.stockItemId, branchId: movement.branchId }).session(session);
    const oldQty = Math.max(existing?.qty ?? 0, 0);
    const oldWac = existing?.wacPaise ?? 0;
    const newQty = oldQty + movement.qtyChange;
    const wacPaise = newQty === 0 ? movement.unitCostPaise : Math.round((oldQty * oldWac + movement.qtyChange * movement.unitCostPaise) / newQty);
    await ItemCost.updateOne(
      { stockItemId: movement.stockItemId, branchId: movement.branchId },
      { $set: { wacPaise, qty: newQty, companyId: movement.companyId } },
      { upsert: true, session },
    );
    return movement.unitCostPaise;
  }
  if (movement.qtyChange < 0) {
    const wac = await currentWac(movement.stockItemId, movement.branchId, session);
    await ItemCost.updateOne(
      { stockItemId: movement.stockItemId, branchId: movement.branchId },
      { $inc: { qty: movement.qtyChange }, $setOnInsert: { wacPaise: wac, companyId: movement.companyId } },
      { upsert: true, session },
    );
    return wac;
  }
  return movement.unitCostPaise ?? null;
}

/**
 * The only way stock changes. Inserts a ledger row, then updates the balance atomically.
 * A sale of the last unit loses the race when available is no longer enough.
 */
export async function post(movements: StockMovement[], session: ClientSession): Promise<void> {
  for (const movement of movements) {
    if (!Number.isInteger(movement.qtyChange) || movement.qtyChange === 0) {
      throw new AppError('VALIDATION', 'Stock quantity must be a whole number other than zero.', 400);
    }
    const unitCostPaise = await applyWac(movement, session);
    await InventoryTransaction.create(
      [
        {
          companyId: movement.companyId,
          stockItemId: movement.stockItemId,
          locationId: movement.locationId,
          branchId: movement.branchId,
          qtyChange: movement.qtyChange,
          bucket: movement.bucket,
          movementType: movement.movementType,
          unitCostPaise,
          refType: movement.refType ?? null,
          refId: movement.refId ?? null,
          refNumber: movement.refNumber ?? null,
          userId: movement.userId ?? null,
          reason: movement.reason ?? null,
        },
      ],
      { session },
    );

    const filter = { companyId: movement.companyId, stockItemId: movement.stockItemId, locationId: movement.locationId };
    const outbound = movement.bucket === 'onHand' && movement.qtyChange < 0;
    if (outbound) {
      const need = -movement.qtyChange;
      const updated = await InventoryBalance.updateOne(
        { ...filter, available: { $gte: need } },
        { $inc: { onHand: movement.qtyChange, available: movement.qtyChange } },
        { session },
      );
      if (updated.modifiedCount === 0) {
        const row = await InventoryBalance.findOne(filter).session(session);
        const left = row?.available ?? 0;
        throw new AppError(
          'STOCK_INSUFFICIENT',
          `Only ${left} left at this location. Reduce the quantity or ask a manager.`,
          409,
          { available: left, stockItemId: movement.stockItemId },
        );
      }
      continue;
    }

    const inc: Record<string, number> = {};
    if (movement.bucket === 'onHand') {
      inc.onHand = movement.qtyChange;
      inc.available = movement.qtyChange;
    } else if (movement.bucket === 'reserved') {
      inc.reserved = movement.qtyChange;
      inc.available = -movement.qtyChange;
      if (movement.qtyChange > 0) {
        const updated = await InventoryBalance.updateOne(
          { ...filter, available: { $gte: movement.qtyChange } },
          { $inc: inc },
          { session },
        );
        if (updated.modifiedCount === 0) {
          throw new AppError('STOCK_INSUFFICIENT', 'Not enough available stock to reserve.', 409);
        }
        continue;
      }
    } else {
      inc[bucketField(movement.bucket)] = movement.qtyChange;
    }

    const insert: Record<string, number | string> = { ...ZERO, branchId: movement.branchId };
    for (const key of Object.keys(inc)) delete insert[key];
    await InventoryBalance.updateOne(
      filter,
      { $inc: inc, $setOnInsert: { ...insert, companyId: movement.companyId, stockItemId: movement.stockItemId, locationId: movement.locationId } },
      { upsert: true, session },
    );
  }
}

export async function availableAt(stockItemId: string, locationId: string): Promise<number> {
  const row = await InventoryBalance.findOne({ stockItemId, locationId });
  return row?.available ?? 0;
}

export async function wacPaise(stockItemId: string, branchId: string): Promise<number> {
  const row = await ItemCost.findOne({ stockItemId, branchId });
  return row?.wacPaise ?? 0;
}

export async function recentMovements(actor: Actor, limit = 8, branchId?: string) {
  const filter: Record<string, unknown> = { companyId: actor.companyId };
  if (branchId) {
    assertBranch(actor, branchId);
    filter.branchId = branchId;
  } else if (actor.branchIds !== 'all') {
    filter.branchId = { $in: actor.branchIds };
  }
  const rows = await InventoryTransaction.find(filter).sort({ createdAt: -1 }).limit(limit);
  return rows.map((row) => ({
    id: String(row._id),
    stockItemId: String(row.stockItemId),
    locationId: String(row.locationId),
    branchId: String(row.branchId),
    qtyChange: row.qtyChange,
    bucket: row.bucket,
    movementType: row.movementType,
    refNumber: row.refNumber ?? '',
    createdAt: row.createdAt ?? null,
  }));
}

export async function listBalances(actor: Actor, branchId?: string) {
  if (branchId) assertBranch(actor, branchId);
  const filter: Record<string, unknown> = { companyId: actor.companyId };
  if (branchId) filter.branchId = branchId;
  else if (actor.branchIds !== 'all') filter.branchId = { $in: actor.branchIds };
  const rows = await InventoryBalance.find(filter).sort({ updatedAt: -1 }).limit(200);
  return {
    items: rows.map((row: BalanceDoc) => ({
      id: String(row._id),
      stockItemId: String(row.stockItemId),
      locationId: String(row.locationId),
      branchId: String(row.branchId),
      onHand: row.onHand,
      reserved: row.reserved,
      available: row.available,
      inTransit: row.inTransit,
      damaged: row.damaged,
      quarantined: row.quarantined,
    })),
  };
}

export interface StockMismatch {
  stockItemId: string;
  locationId: string;
  field: string;
  balance: number;
  ledger: number;
}

/** Nightly check: every balance must equal the sum of its ledger rows. */
export async function reconcile(companyId?: string): Promise<StockMismatch[]> {
  const balances = await InventoryBalance.find(companyId ? { companyId } : {});
  const mismatches: StockMismatch[] = [];
  for (const balance of balances) {
    const rows = await InventoryTransaction.find({ stockItemId: balance.stockItemId, locationId: balance.locationId });
    const sums = { onHand: 0, reserved: 0, inTransit: 0, damaged: 0, quarantine: 0 };
    for (const row of rows) sums[row.bucket] += row.qtyChange;
    const expected = {
      onHand: sums.onHand,
      reserved: sums.reserved,
      available: sums.onHand - sums.reserved,
      inTransit: sums.inTransit,
      damaged: sums.damaged,
      quarantined: sums.quarantine,
    };
    for (const field of Object.keys(expected) as Array<keyof typeof expected>) {
      if (balance[field] !== expected[field]) {
        mismatches.push({
          stockItemId: String(balance.stockItemId),
          locationId: String(balance.locationId),
          field,
          balance: balance[field],
          ledger: expected[field],
        });
      }
    }
  }
  return mismatches;
}
